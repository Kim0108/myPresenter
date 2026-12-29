//! What a browser needs to draw a screen of the booth by itself. The booth lays out the words and sends
//! each slide once, ready to paint. After that only what changes on the screen follows, with the
//! booth's clock, and the browser draws every frame in between (`player.rs`). No font file leaves the booth.
use super::*;
use reveal::{TextGroup, TextOrder};
use serde::{Deserialize, Serialize};

/// Raise it when a packet changes, or a type inside one. A browser with another format gets pictures.
pub const SCENE_FORMAT: u32 = 1;
/// The most a message may unpack to.
const LIMIT: usize = 64 << 20;

/// A slide at the size it was laid out in: two screens can show the same slide.
pub type SlideKey = (u64, u32, u32);
pub type EntranceKey = (SlideKey, Option<u64>, TextGroup, TextOrder);

#[derive(Serialize, Deserialize)]
pub enum Packet {
    /// Everything sent before is gone.
    Clear,
    /// These slides do not come back.
    Forget(Vec<SlideKey>),
    Glyph(u32, Curves),
    Slide(SlideKey, Baked),
    Entrance(EntranceKey, Entrance),
    /// A background that moves, where its clock is now, as JSON: the form that saved songs have.
    Made(MediaId, String, f64, Vec<f64>),
    /// A PNG or JPEG file.
    Image(MediaId, Vec<u8>),
    /// The file a background asks for by this name.
    File(String, Vec<u8>),
    Screen(String, Box<State>),
    /// This screen comes as pictures now.
    Pictures(String),
}

/// Small enough for a slow line: the same bytes of all glyphs stand together (`packed`), which deflate folds.
pub fn pack(packets: &[Packet]) -> Vec<u8> {
    miniz_oxide::deflate::compress_to_vec(&postcard::to_stdvec(packets).expect("scene packets"), 4)
}

pub fn unpack(bytes: &[u8]) -> Result<Vec<Packet>, String> {
    let bytes = miniz_oxide::inflate::decompress_to_vec_with_limit(bytes, LIMIT).map_err(|e| e.to_string())?;
    postcard::from_bytes(&bytes).map_err(|e| e.to_string())
}

/// Plain numbers, byte 0 of every item first, then byte 1.
pub(super) mod packed {
    use bytemuck::Pod;
    use serde::{Deserialize, Deserializer, Serializer, de::Error};

    pub fn serialize<T: Pod, S: Serializer>(list: &[T], s: S) -> Result<S::Ok, S::Error> {
        let (bytes, size) = (bytemuck::cast_slice::<T, u8>(list), size_of::<T>());
        s.serialize_bytes(&(0..size).flat_map(|b| bytes.iter().skip(b).step_by(size).copied()).collect::<Vec<_>>())
    }

    pub fn deserialize<'d, T: Pod, D: Deserializer<'d>>(d: D) -> Result<Vec<T>, D::Error> {
        let (bytes, size) = (<&[u8]>::deserialize(d)?, size_of::<T>());
        if bytes.len() % size != 0 { return Err(D::Error::custom("cut short")); }
        let mut list = vec![T::zeroed(); bytes.len() / size];
        let (count, out) = (list.len(), bytemuck::cast_slice_mut::<T, u8>(&mut list));
        for (i, byte) in bytes.iter().enumerate() { out[i % count * size + i / count] = *byte; }
        Ok(list)
    }
}

/// The outline of one glyph as the shader reads it, counted from zero.
#[derive(Serialize, Deserialize, Clone)]
pub struct Curves {
    #[serde(with = "packed")]
    curves: Vec<[f32; 4]>,
    #[serde(with = "packed")]
    bands: Vec<u32>,
    /// So many numbers at the start of `bands` say where its lists are. The rest are curves.
    heads: u32,
}

impl Curves {
    pub fn bytes(&self) -> usize { self.curves.len() * 16 + self.bands.len() * 4 }
}

/// A slide laid out: everything but the painting is done.
#[derive(Serialize, Deserialize, Clone)]
pub struct Baked {
    pub(super) width: u32,
    pub(super) drawing: Drawing,
    pub(super) lines: Vec<[f32; 5]>,
    pub(super) glass: Option<[f32; 5]>,
}

/// The words of a slide in groups that come in one after another.
#[derive(Serialize, Deserialize, Clone)]
pub struct Entrance {
    pub(super) width: u32,
    pub(super) current: Drawing,
    pub(super) previous: Option<Drawing>,
    pub(super) continuity: u8,
}

/// Slides that came ready, by the ids of the slides that stand for them.
#[derive(Default)]
pub(super) struct Ready {
    pub slides: HashMap<u64, Baked>,
    pub entrances: HashMap<(u64, Option<u64>, TextGroup, TextOrder), Entrance>,
}

impl SlugInstance {
    fn scaled(&mut self, k: f32) {
        // One pixel round the glyph for its soft edge, whatever the size.
        let [x, y] = [0, 1].map(|n| (self.size[n] * k).max(1e-6));
        let (dx, dy) = ((1. - k) * (self.em[2] - self.em[0]) / x, (1. - k) * (self.em[3] - self.em[1]) / y);
        self.em = [self.em[0] - dx, self.em[1] - dy, self.em[2] + dx, self.em[3] + dy];
        self.pos = self.pos.map(|p| p * k - (1. - k));
        self.size = [x, y].map(|s| s + 2. * (1. - k));
        self.motion[0] *= k;
    }
}

impl Drawing {
    fn glyphs(&self) -> impl Iterator<Item = &SlugInstance> { self.slugs.iter().chain(&self.shadows) }

    fn scaled(&self, k: f32) -> Self {
        let mut d = self.clone();
        for g in d.slugs.iter_mut().chain(&mut d.shadows) { g.scaled(k); }
        d.blur *= k;
        for g in &mut d.groups { g.scaled(k); }
        for (source, q) in &mut d.quads {
            q.rect = q.rect.map(|v| v * k);
            q.params = q.params.map(|v| v * k);
            if let Source::Layer((_, w, h)) = source { [*w, *h] = [*w, *h].map(|v| (v as f32 * k).round().max(1.) as u32); }
        }
        d
    }

    /// Ids of the booth become ids of this renderer.
    fn translate(&mut self, glyph: &impl Fn(u32) -> Option<u32>) {
        for list in [&mut self.slugs, &mut self.shadows] {
            for g in list { match glyph(g.glyph[0]) { Some(at) => g.glyph[0] = at, None => g.color = [0.; 4] } }
        }
        for (source, _) in &mut self.quads {
            if let Source::Layer(key) = source { key.0 = local(*key); }
        }
    }
}

/// The id that stands for a slide of the booth here.
pub(super) fn local(key: SlideKey) -> u64 {
    use std::hash::{Hash, Hasher};
    let mut h = std::collections::hash_map::DefaultHasher::new();
    key.hash(&mut h);
    h.finish()
}

impl Baked {
    pub fn glyphs(&self) -> impl Iterator<Item = u32> { self.drawing.glyphs().map(|g| g.glyph[0]) }
    pub(super) fn at(&self, width: u32) -> Drawing { self.drawing.scaled(width as f32 / self.width as f32) }
    pub(super) fn lines_at(&self, width: u32) -> Vec<[f32; 5]> {
        let k = width as f32 / self.width as f32;
        self.lines.iter().map(|l| l.map(|v| v * k)).collect()
    }
    pub(super) fn glass_at(&self, width: u32) -> Option<[f32; 5]> {
        self.glass.map(|g| g.map(|v| v * width as f32 / self.width as f32))
    }
}

impl Entrance {
    pub fn glyphs(&self) -> impl Iterator<Item = u32> {
        self.current.glyphs().chain(self.previous.iter().flat_map(Drawing::glyphs)).map(|g| g.glyph[0])
    }
    pub(super) fn at(&self, width: u32) -> (Drawing, Option<Drawing>) {
        let k = width as f32 / self.width as f32;
        (self.current.scaled(k), self.previous.as_ref().map(|d| d.scaled(k)))
    }
}

#[cfg(not(target_arch = "wasm32"))]
impl Renderer {
    pub fn bake(&mut self, slide: &Slide, width: u32, height: u32) -> Baked {
        Baked { width, drawing: self.prepare_layer(slide, width, height, None), lines: self.text_lines(slide, width, height), glass: self.glass_box(slide, width, height) }
    }

    pub fn bake_entrance(&mut self, slide: &Slide, previous: Option<&Slide>, group: TextGroup, order: TextOrder, width: u32, height: u32) -> Entrance {
        let p = reveal::Prepared::new(self, slide, previous, group, order, width, height);
        Entrance { width, current: p.current, previous: p.previous, continuity: p.continuity }
    }

    /// The outline behind a glyph number of a slide. Numbers stay the same until the fonts change.
    pub fn glyph_curves(&self, start: u32) -> Option<Curves> {
        let store = &self.text.slug;
        let heads = store.heads.get(&start).copied()?;
        let from = start as usize;
        let list = |n: usize| (store.bands[from + 2 * n] as usize, store.bands[from + 2 * n + 1] as usize);
        let end = (0..heads as usize / 2).map(|n| { let (count, at) = list(n); at + count }).max()?.max(heads as usize);
        let mut bands = store.bands[from..from + end].to_vec();
        let used = &mut bands[heads as usize..];
        let (low, high) = (used.iter().copied().min()?, used.iter().copied().max()?);
        for i in used { *i -= low; }
        // A curve ends where the next entry starts.
        Some(Curves { curves: store.curves[low as usize..high as usize + 2].to_vec(), bands, heads })
    }

    /// Where the clock of a moving background is, for a browser that takes over from here.
    pub fn made_clock(&self, id: MediaId) -> Option<(f64, Vec<f64>)> {
        match self.media.get(&id) { Some(Media::Made(m)) => Some(m.clock()), _ => None }
    }
}

impl Renderer {
    /// Takes the outline of a glyph, and gives its number here.
    pub(super) fn add_curves(&mut self, c: Curves) -> u32 {
        let store = &mut self.text.slug;
        let (start, base) = (store.bands.len() as u32, store.curves.len() as u32);
        let heads = c.heads as usize;
        store.bands.extend(c.bands.iter().enumerate().map(|(n, v)| if n < heads { *v } else { v + base }));
        store.curves.extend(c.curves);
        store.dirty = true;
        start
    }

    pub(super) fn add_slide(&mut self, key: SlideKey, mut b: Baked, glyph: impl Fn(u32) -> Option<u32>) {
        b.drawing.translate(&glyph);
        self.ready.slides.insert(local(key), b);
    }

    pub(super) fn add_entrance(&mut self, (key, before, group, order): EntranceKey, mut e: Entrance, glyph: impl Fn(u32) -> Option<u32>) {
        e.current.translate(&glyph);
        if let Some(d) = &mut e.previous { d.translate(&glyph); }
        self.ready.entrances.insert((local(key), before.map(|id| local((id, key.1, key.2))), group, order), e);
    }

    pub(super) fn forget_slides(&mut self, keys: &[SlideKey]) {
        for key in keys {
            let id = local(*key);
            self.ready.slides.remove(&id);
            self.ready.entrances.retain(|k, _| k.0 != id && k.1 != Some(id));
            self.layers.retain(|k, _| k.0 != id);
            self.lines.retain(|k, _| k.0 != id);
            self.glass.retain(|k, _| k.0 != id);
        }
    }

    /// Everything the booth sent.
    pub(super) fn forget_all(&mut self) {
        self.ready = Ready::default();
        self.release_draft_media();
        self.text.slug = Default::default();
        self.slug_gpu = None;
    }
}

/// What one screen shows at one moment. Slides, media and glyphs are named, not contained.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct State {
    /// The booth's clock, in seconds.
    pub time: f64,
    pub width: u32,
    pub height: u32,
    pub background: Option<Fill>,
    pub media: Vec<(MediaId, [f32; 4], f32)>,
    pub current: Option<Shown>,
    pub previous: Option<Shown>,
    pub progress: f32,
    pub transition: Transition,
    pub props: Option<Shown>,
    pub message: Option<Shown>,
    pub backdrop: Option<Backdrop>,
    pub scrim: [f32; 4],
    pub backdrop_slides: Option<(Option<Shown>, Option<Shown>)>,
    pub column: Vec<Row>,
    pub opacity: f32,
    pub views: Vec<View>,
}

/// A slide by name, and how far the words of a stage screen have come in.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq)]
pub struct Shown { pub key: SlideKey, pub entry: Option<(TextGroup, TextOrder, f32)> }

/// A verse of the lyric column ([`Verse`]).
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq)]
pub struct Row { pub slide: Shown, pub rect: [f32; 4], pub rows: [f32; 2], pub opacity: [f32; 2], pub window: [f32; 2], pub feather: f32, pub beyond: [f32; 2] }

/// Another screen inside this one ([`StageView`]).
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct View { pub source: Option<Box<State>>, pub rect: [f32; 4], pub overlay: Option<Shown> }

impl Shown {
    pub fn of(slide: &Slide, width: u32, height: u32) -> Self {
        Shown { key: (slide.id, width, height), entry: slide.stage_entry() }
    }

    /// A slide that only has its name. Its layer comes from [`Ready`].
    pub(super) fn slide(&self) -> Slide {
        let elements = self.entry.map(|entry| Element::Text {
            text: String::new(), font: String::new(), bold: false, italic: false, wrap: false, shrink: false,
            align: HAlign::Left, valign: VAlign::Top, rect: [0.; 4], max_size: 0.,
            style: Style { lyric: None, stage_entry: Some(entry), min_scale: 1., fill: [0.; 4], outline: [0.; 4], outline_width: 0.,
                shadow: [0.; 4], shadow_offset: [0.; 2], shadow_blur: 0., band: [0.; 4], band_shape: None, band_mode: BandMode::Box },
        });
        Slide { id: local(self.key), elements: elements.into_iter().collect() }
    }
}

fn lerp(a: f32, b: f32, u: f32) -> f32 { a + (b - a) * u }
fn lerps<const N: usize>(a: [f32; N], b: [f32; N], u: f32) -> [f32; N] { std::array::from_fn(|n| lerp(a[n], b[n], u)) }

/// Both or neither, and then between them.
fn both<A: Copy>(a: Option<A>, b: Option<A>, mix: impl Fn(A, A) -> Option<A>) -> Option<Option<A>> {
    match (a, b) { (None, None) => Some(None), (Some(a), Some(b)) => mix(a, b).map(Some), _ => None }
}

impl Shown {
    fn toward(self, b: Self, u: f32) -> Option<Self> {
        let entry = both(self.entry, b.entry, |a, b| ((a.0, a.1) == (b.0, b.1)).then(|| (a.0, a.1, lerp(a.2, b.2, u))))?;
        (self.key == b.key).then_some(Shown { key: self.key, entry })
    }
}

impl State {
    /// The moment `u` of the way to `b` (0 to 1), when the same things are on both: only their places,
    /// opacities and progress differ. None when something else came on screen.
    pub fn toward(&self, b: &State, u: f32) -> Option<State> {
        let shown = |a: Option<Shown>, b: Option<Shown>| both(a, b, |a, b| a.toward(b, u));
        let fill = |a: Fill, b: Fill| Some(match (a, b) {
            (Fill::Living(m, p), Fill::Living(n, q)) if m == n => Fill::Living(m, lerps(p, q, u)),
            (Fill::Blend(m, o, s, p), Fill::Blend(n, r, t, q)) if (m, o) == (n, r) => Fill::Blend(m, o, lerp(s, t, u), lerps(p, q, u)),
            _ if a == b => a,
            _ => return None,
        });
        // The old slide leaves the screen: at the end of the change, or earlier when the new words come in for longer.
        let gone = b.previous.is_none() && self.previous.is_some() && self.progress < 1.;
        let ends = gone && b.progress >= 1.;
        if (self.width, self.height, self.backdrop) != (b.width, b.height, b.backdrop) || self.media.len() != b.media.len()
            || self.column.len() != b.column.len() || self.views.len() != b.views.len()
            || self.media.iter().zip(&b.media).any(|(a, b)| a.0 != b.0)
            || b.progress < self.progress || (!ends && self.transition != b.transition) { return None; }
        Some(State {
            time: self.time + (b.time - self.time) * f64::from(u),
            width: self.width, height: self.height,
            background: both(self.background, b.background, fill)?,
            media: self.media.iter().zip(&b.media).map(|(a, b)| (a.0, lerps(a.1, b.1, u), lerp(a.2, b.2, u))).collect(),
            current: shown(self.current, b.current)?,
            previous: if gone { self.previous } else { shown(self.previous, b.previous)? },
            progress: lerp(self.progress, b.progress, u),
            transition: self.transition,
            props: shown(self.props, b.props)?,
            message: shown(self.message, b.message)?,
            backdrop: self.backdrop, scrim: lerps(self.scrim, b.scrim, u),
            backdrop_slides: match (self.backdrop_slides, b.backdrop_slides) {
                (None, None) => None,
                (Some(a), Some(b)) => Some((shown(a.0, b.0)?, if gone { a.1 } else { shown(a.1, b.1)? })),
                _ => return None,
            },
            column: self.column.iter().zip(&b.column).map(|(a, b)| Some(Row {
                slide: a.slide.toward(b.slide, u)?, rect: lerps(a.rect, b.rect, u), rows: lerps(a.rows, b.rows, u), opacity: lerps(a.opacity, b.opacity, u),
                window: lerps(a.window, b.window, u), feather: lerp(a.feather, b.feather, u), beyond: lerps(a.beyond, b.beyond, u),
            })).collect::<Option<_>>()?,
            opacity: lerp(self.opacity, b.opacity, u),
            views: self.views.iter().zip(&b.views).map(|(a, b)| Some(View {
                source: match (&a.source, &b.source) {
                    (None, None) => None,
                    (Some(a), Some(b)) => Some(Box::new(a.toward(b, u)?)),
                    _ => return None,
                },
                rect: lerps(a.rect, b.rect, u), overlay: shown(a.overlay, b.overlay)?,
            })).collect::<Option<_>>()?,
        })
    }

    /// Whether `b` shows the same but for the time.
    pub fn same(&self, b: &State) -> bool {
        fn still(s: &State) -> State {
            let mut s = s.clone();
            s.time = 0.;
            for v in &mut s.views { if let Some(source) = &mut v.source { *source = Box::new(still(source)); } }
            s
        }
        still(self) == still(b)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_reflection::{Tracer, TracerConfig};

    /// A booth and the Web app can come from two releases. The number says whether they understand each other, so it has
    /// to rise with every change to a type that travels.
    #[test]
    fn a_change_to_the_packets_raises_the_format() {
        let mut tracer = Tracer::new(TracerConfig::default());
        macro_rules! every { ($($t:ty)*) => { $(tracer.trace_simple_type::<$t>().expect(stringify!($t));)* } }
        every!(Direction Mask Backdrop Fill Transition TextGroup TextOrder Draw Source Packet);
        let shape = format!("{} {:?}", size_of::<SlugInstance>(), tracer.registry().expect("every variant"));
        println!("{shape}");
        let sum = shape.bytes().fold(0xcbf2_9ce4_8422_2325_u64, |h, b| (h ^ u64::from(b)).wrapping_mul(0x100_0000_01b3));
        assert_eq!((SCENE_FORMAT, sum), (1, 20307797888475887), "a packet changed: raise SCENE_FORMAT, then write the new number and sum here");
    }
}
