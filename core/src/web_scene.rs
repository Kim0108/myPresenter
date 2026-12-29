//! The screens for a browser that draws them itself (renderer `wire.rs`): each slide, glyph and picture
//! once, and after that only what changes. A screen with a video or a camera still goes as pictures.
use crate::{show::Frame, slides::Decode};
use renderer::{
    Element, Fill, MediaId, Renderer, Slide,
    wire::{self, Baked, Curves, Entrance, EntranceKey, Packet, Row, Shown, SlideKey, State, View},
};
use std::{
    collections::{HashMap, HashSet},
    sync::{Arc, Mutex, OnceLock, Weak},
};

/// Seconds between two moments of a movement. The browser draws the frames in between.
const PACE: f64 = 0.045;
/// Slides kept ready, for all browsers together.
const SLIDES: usize = 160;
/// Pictures and moving backgrounds kept ready, for all browsers together.
const MEDIA: usize = 64;
/// Longest side of a picture for a browser.
const PICTURE: u32 = 1600;

/// Something that is sent once.
pub enum Content {
    Slide { key: SlideKey, baked: Baked, glyphs: Glyphs },
    Entrance { key: EntranceKey, entrance: Entrance, glyphs: Glyphs },
    Made { id: MediaId, version: u32, recipe: Arc<background::Recipe>, clock: f64, phases: Vec<f64> },
    Picture { id: MediaId, source: Arc<Decode>, file: OnceLock<Vec<u8>> },
}
type Glyphs = Vec<(u32, Arc<Curves>)>;

/// One moment of a screen with everything it is made of. No state: the screen comes as pictures.
pub struct Moment { pub state: Option<State>, pub needs: Vec<Arc<Content>> }

/// The latest moment of one preview, for the bridge that sends it.
pub struct Slot { latest: Mutex<(u64, Option<Arc<Moment>>)>, ready: Mutex<Weak<tokio::sync::Notify>> }

static SLOTS: OnceLock<Mutex<HashMap<String, Weak<Slot>>>> = OnceLock::new();

impl Slot {
    pub fn open(name: &str) -> Arc<Self> {
        let slot = Arc::new(Slot { latest: Default::default(), ready: Default::default() });
        let mut slots = SLOTS.get_or_init(Default::default).lock().expect("scene slots");
        slots.retain(|_, s| s.strong_count() > 0);
        slots.insert(name.into(), Arc::downgrade(&slot));
        slot
    }

    pub fn subscribe(name: &str, ready: &Arc<tokio::sync::Notify>) -> Option<Arc<Self>> {
        let slot = SLOTS.get()?.lock().ok()?.get(name)?.upgrade()?;
        *slot.ready.lock().ok()? = Arc::downgrade(ready);
        ready.notify_one();
        Some(slot)
    }

    pub fn after(&self, seen: u64) -> Option<(u64, Arc<Moment>)> {
        let latest = self.latest.lock().ok()?;
        (latest.0 > seen).then(|| latest.1.clone().map(|m| (latest.0, m)))?
    }

    fn publish(&self, moment: Moment) {
        let Ok(mut latest) = self.latest.lock() else { return };
        *latest = (latest.0 + 1, Some(Arc::new(moment)));
        drop(latest);
        if let Some(ready) = self.ready.lock().ok().and_then(|r| r.upgrade()) { ready.notify_one(); }
    }
}

/// A preview that a browser draws itself.
pub struct Stream { slot: Arc<Slot>, last: Option<State>, pub drawn_there: bool }

impl Stream {
    pub fn open(name: &str) -> Self { Stream { slot: Slot::open(name), last: None, drawn_there: false } }

    /// Sends the moment when it is another one. None: this screen needs pictures.
    pub fn show(&mut self, moment: Option<(State, Vec<Arc<Content>>)>) {
        let Some((state, needs)) = moment else {
            if self.drawn_there { self.slot.publish(Moment { state: None, needs: Vec::new() }); }
            (self.drawn_there, self.last) = (false, None);
            return;
        };
        if let Some(last) = &self.last && (last.same(&state) || state.time - last.time < PACE && last.toward(&state, 0.5).is_some() && !ends(last, &state)) { return; }
        self.drawn_there = true;
        self.last = Some(state.clone());
        self.slot.publish(Moment { state: Some(state), needs });
    }
}

/// The old slide is gone: the end of a movement never waits.
fn ends(last: &State, state: &State) -> bool { last.previous.is_some() != state.previous.is_some() }

#[derive(Default)]
pub struct Exporter {
    slides: HashMap<SlideKey, (Arc<Content>, u64)>,
    entrances: HashMap<EntranceKey, (Arc<Content>, u64)>,
    glyphs: HashMap<u32, Arc<Curves>>,
    /// Pictures and moving backgrounds.
    media: HashMap<MediaId, (Arc<Content>, u64)>,
    /// Never the same number twice, also when a background was dropped and comes back changed.
    versions: u32,
    tick: u64,
}

impl Exporter {
    /// The state of a screen, or None when a browser cannot draw it. `source` finds the frame of
    /// another screen that is shown inside this one.
    pub fn state<'f>(
        &mut self, f: &Frame, (width, height): (u32, u32), time: f64, opacity: f32,
        source: &dyn Fn(&str) -> Option<(&'f Frame, (u32, u32), f32)>, media: &dyn Fn(MediaId) -> Option<Known>, r: &mut Renderer,
    ) -> Option<(State, Vec<Arc<Content>>)> {
        self.tick += 1;
        let mut needs = Vec::new();
        let state = self.build(f, (width, height), time, opacity, source, media, r, &mut needs)?;
        if self.slides.len() > SLIDES || self.entrances.len() > SLIDES {
            let old = self.tick.saturating_sub(SLIDES as u64 / 2);
            self.slides.retain(|_, s| s.1 >= old);
            self.entrances.retain(|_, s| s.1 >= old);
        }
        if self.media.len() > MEDIA {
            let old = self.tick.saturating_sub(MEDIA as u64 / 2);
            self.media.retain(|_, m| m.1 >= old);
        }
        Some((state, needs))
    }

    #[allow(clippy::too_many_arguments)]
    fn build<'f>(
        &mut self, f: &Frame, size: (u32, u32), time: f64, opacity: f32,
        source: &dyn Fn(&str) -> Option<(&'f Frame, (u32, u32), f32)>, media: &dyn Fn(MediaId) -> Option<Known>, r: &mut Renderer, needs: &mut Vec<Arc<Content>>,
    ) -> Option<State> {
        for id in fill_media(f.background).chain(f.media.iter().map(|m| m.0)) { self.medium(id, media, r, needs)?; }
        let mut shown = |s: Option<&Slide>| -> Option<Option<Shown>> {
            Some(match s { Some(s) => { self.slide(s, size, media, r, needs)?; Some(Shown::of(s, size.0, size.1)) } None => None })
        };
        let (current, previous, props, message) = (shown(f.current.as_ref())?, shown(f.previous.as_ref())?, shown(f.props.as_ref())?, shown(f.message.as_ref())?);
        let backdrop_slides = match &f.backdrop_slides { Some((c, p)) => Some((shown(c.as_ref())?, shown(p.as_ref())?)), None => None };
        let mut column = Vec::new();
        for v in &f.column {
            column.push(Row { slide: shown(Some(&v.slide))??, rect: v.rect, rows: v.rows, opacity: v.opacity, window: v.window, feather: v.feather, beyond: v.beyond });
        }
        let mut views = Vec::new();
        for p in &f.previews {
            let overlay = match &p.overlay { Some(s) => { self.slide(s, size, media, r, needs)?; Some(Shown::of(s, size.0, size.1)) } None => None };
            let inner = match source(&p.screen_id) {
                Some((f, size, opacity)) => Some(Box::new(self.build(f, size, time, opacity, &|_| None, media, r, needs)?)),
                None => None,
            };
            views.push(View { source: inner, rect: p.rect, overlay });
        }
        if let (renderer::Transition::Reveal(group, order), Some(slide)) = (f.transition, &f.current) && f.progress < 1. {
            let key = ((slide.id, size.0, size.1), f.previous.as_ref().map(|s| s.id), group, order);
            let tick = self.tick;
            let content = match self.entrances.get_mut(&key) {
                Some(kept) => { kept.1 = tick; kept.0.clone() }
                None => {
                    let entrance = r.bake_entrance(slide, f.previous.as_ref(), group, order, size.0, size.1);
                    let content = Arc::new(Content::Entrance { key, glyphs: self.curves(entrance.glyphs(), r), entrance });
                    self.entrances.insert(key, (content.clone(), tick));
                    content
                }
            };
            needs.push(content);
        }
        Some(State {
            time, width: size.0, height: size.1, background: f.background, media: f.media.clone(), current, previous, progress: f.progress,
            transition: f.transition, props, message, backdrop: f.backdrop, scrim: f.scrim, backdrop_slides, column, opacity, views,
        })
    }

    fn slide(&mut self, slide: &Slide, (w, h): (u32, u32), media: &dyn Fn(MediaId) -> Option<Known>, r: &mut Renderer, needs: &mut Vec<Arc<Content>>) -> Option<()> {
        for e in &slide.elements {
            match e {
                Element::Image { media: id, .. } | Element::Watermark { media: id, .. } => self.medium(*id, media, r, needs)?,
                Element::Layer { slide, size, .. } => self.slide(slide, (size[0], size[1]), media, r, needs)?,
                _ => {}
            }
        }
        let (key, tick) = ((slide.id, w, h), self.tick);
        let content = match self.slides.get_mut(&key) {
            Some(kept) => { kept.1 = tick; kept.0.clone() }
            None => {
                let baked = r.bake(slide, w, h);
                let content = Arc::new(Content::Slide { key, glyphs: self.curves(baked.glyphs(), r), baked });
                self.slides.insert(key, (content.clone(), tick));
                content
            }
        };
        needs.push(content);
        Some(())
    }

    fn curves(&mut self, starts: impl Iterator<Item = u32>, r: &Renderer) -> Glyphs {
        let starts: std::collections::BTreeSet<u32> = starts.collect();
        starts.into_iter().filter_map(|start| {
            if let Some(kept) = self.glyphs.get(&start) { return Some((start, kept.clone())); }
            let curves = Arc::new(r.glyph_curves(start)?);
            self.glyphs.insert(start, curves.clone());
            Some((start, curves))
        }).collect()
    }

    fn medium(&mut self, id: MediaId, media: &dyn Fn(MediaId) -> Option<Known>, r: &Renderer, needs: &mut Vec<Arc<Content>>) -> Option<()> {
        let kept = self.media.get(&id).map(|m| m.0.clone());
        let content = match kept.as_deref() {
            Some(Content::Picture { .. }) => kept?,
            before => match media(id)? {
                Known::Picture(source) => Arc::new(Content::Picture { id, source, file: OnceLock::new() }),
                Known::Made(recipe) => match before {
                    Some(Content::Made { recipe: sent, .. }) if **sent == *recipe => kept?,
                    _ => {
                        let (clock, phases) = r.made_clock(id)?;
                        self.versions += 1;
                        Arc::new(Content::Made { id, version: self.versions, recipe, clock, phases })
                    }
                },
            },
        };
        self.media.insert(id, (content.clone(), self.tick));
        needs.push(content);
        Some(())
    }
}

fn fill_media(fill: Option<Fill>) -> impl Iterator<Item = MediaId> {
    let (a, b) = match fill { Some(Fill::Media(id) | Fill::Living(id, _)) => (Some(id), None), Some(Fill::Blend(a, b, ..)) => (Some(a), Some(b)), _ => (None, None) };
    a.into_iter().chain(b)
}

/// Where a medium of the renderer comes from.
pub enum Known { Picture(Arc<Decode>), Made(Arc<background::Recipe>) }

/// What one browser has. When it holds much, everything starts again, in the message that needs it.
#[derive(Default)]
pub struct Sent {
    slides: HashSet<SlideKey>,
    entrances: HashSet<EntranceKey>,
    glyphs: HashSet<u32>,
    glyph_bytes: usize,
    pictures: HashSet<MediaId>,
    made: HashMap<MediaId, u32>,
    files: HashSet<String>,
    /// The browser starts empty, and keeps nothing of a connection before this one.
    begun: bool,
    last: HashMap<String, Arc<Moment>>,
}

/// A message, and the pictures that go after it.
pub struct Message { pub bytes: Vec<u8>, pub pictures: Vec<Arc<Content>> }

const KEEP_SLIDES: usize = 64;
const KEEP_GLYPHS: usize = 24 << 20;
const KEEP_PICTURES: usize = 32;

impl Sent {
    /// Other previews than before.
    pub fn renew(&mut self) { self.last.clear(); }

    pub fn message(&mut self, name: &str, moment: Arc<Moment>) -> Message {
        let (mut packets, mut pictures) = (Vec::new(), Vec::new());
        if self.glyph_bytes > KEEP_GLYPHS || self.pictures.len() + self.made.len() > KEEP_PICTURES {
            *self = Self { last: std::mem::take(&mut self.last), ..Self::default() };
        }
        let again = if self.begun { HashMap::new() } else { packets.push(Packet::Clear); self.last.clone() };
        self.begun = true;
        for (name, moment) in again.iter().filter(|m| *m.0 != name) { self.add(name, moment, &mut packets, &mut pictures); }
        self.add(name, &moment, &mut packets, &mut pictures);
        self.last.insert(name.into(), moment);
        Message { bytes: wire::pack(&packets), pictures }
    }

    fn add(&mut self, name: &str, moment: &Moment, packets: &mut Vec<Packet>, pictures: &mut Vec<Arc<Content>>) {
        let Some(state) = &moment.state else { packets.push(Packet::Pictures(name.into())); return };
        if self.slides.len() > KEEP_SLIDES {
            // The other screens of this browser still show theirs.
            let now: HashSet<SlideKey> = self.last.values().flat_map(|m| &m.needs).chain(&moment.needs)
                .filter_map(|c| match &**c { Content::Slide { key, .. } => Some(*key), _ => None }).collect();
            let gone: Vec<SlideKey> = self.slides.iter().filter(|k| !now.contains(*k)).copied().collect();
            for key in &gone { self.slides.remove(key); }
            // As the browser does: an entrance goes with its slide and with the slide before it.
            self.entrances.retain(|&(key, before, ..)| now.contains(&key) && before.is_none_or(|id| now.contains(&(id, key.1, key.2))));
            packets.push(Packet::Forget(gone));
        }
        // First what the slides refer to
        for content in &moment.needs {
            match &**content {
                Content::Made { id, version, recipe, clock, phases } if self.made.get(id) != Some(version) => {
                    self.made.insert(*id, *version);
                    packets.push(Packet::Made(*id, serde_json::to_string(&**recipe).expect("recipe"), *clock, phases.clone()));
                    for picture in recipe.pictures() {
                        if let background::Picture::File(path) = picture && self.files.insert(path.into())
                            && let Some(bytes) = picture_file(path.as_ref()) { packets.push(Packet::File(path.into(), bytes)); }
                    }
                }
                Content::Picture { id, .. } if self.pictures.insert(*id) => pictures.push(content.clone()),
                Content::Slide { glyphs, .. } | Content::Entrance { glyphs, .. } => for (start, curves) in glyphs {
                    if self.glyphs.insert(*start) {
                        self.glyph_bytes += curves.bytes();
                        packets.push(Packet::Glyph(*start, (**curves).clone()));
                    }
                },
                _ => {}
            }
        }
        for content in &moment.needs {
            match &**content {
                Content::Slide { key, baked, .. } if self.slides.insert(*key) => packets.push(Packet::Slide(*key, baked.clone())),
                Content::Entrance { key, entrance, .. } if self.entrances.insert(*key) => packets.push(Packet::Entrance(*key, entrance.clone())),
                _ => {}
            }
        }
        packets.push(Packet::Screen(name.into(), Box::new(state.clone())));
    }
}

/// The message with one picture. Reads and shrinks the file: not for the frame loop.
pub fn picture(content: &Content) -> Option<Vec<u8>> {
    let Content::Picture { id, source, file } = content else { return None };
    let file = file.get_or_init(|| source.decode().ok().and_then(|(img, _)| small(img.into())).unwrap_or_default());
    (!file.is_empty()).then(|| wire::pack(&[Packet::Image(*id, file.clone())]))
}

fn picture_file(path: &std::path::Path) -> Option<Vec<u8>> { small(crate::slides::picture(path).ok()?.0) }

/// A picture as a file for a screen in a page: JPEG, or PNG when something shines through it.
fn small(img: image::DynamicImage) -> Option<Vec<u8>> {
    let img = if img.width().max(img.height()) > PICTURE { img.resize(PICTURE, PICTURE, image::imageops::FilterType::Triangle) } else { img }.into_rgba8();
    let mut file = Vec::new();
    if img.pixels().all(|p| p.0[3] == 255) {
        jpeg_encoder::Encoder::new(&mut file, 86).encode(&img, img.width() as u16, img.height() as u16, jpeg_encoder::ColorType::Rgba).ok()?;
    } else {
        img.write_to(&mut std::io::Cursor::new(&mut file), image::ImageFormat::Png).ok()?;
    }
    Some(file)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::show::StagePreview;
    use renderer::{player::Player, *};

    const SIZE: (u32, u32) = (1280, 720);
    fn engine() -> Renderer { Renderer::new(include_bytes!("../../assets/fonts/NotoSans-Black.ttf").to_vec(), false) }

    fn style(n: usize) -> Style {
        Style { lyric: None, stage_entry: None, min_scale: 0.5, fill: [1., 0.95, 0.8, 1.], outline: [0., 0., 0., 1.], outline_width: if n % 2 == 0 { 3. } else { 0. },
            shadow: [0., 0., 0., 0.8], shadow_offset: [2., 4.], shadow_blur: 9., band: [0., 0.1, 0.3, if n % 3 == 0 { 0. } else { 0.6 }],
            band_shape: Some([24., 12., 10.]), band_mode: [BandMode::Box, BandMode::Lines, BandMode::Glass][n % 3] }
    }

    fn words(id: u64, text: &str) -> Slide {
        Slide { id, elements: vec![Element::Text { text: text.into(), font: "Noto Sans".into(), bold: true, italic: false, wrap: true, shrink: true, align: HAlign::Center,
            valign: VAlign::Middle, rect: [80., 180., 1120., 360.], max_size: 90., style: style(id as usize) }] }
    }

    fn frame(current: Option<Slide>, previous: Option<Slide>, transition: Transition, progress: f32) -> Frame {
        Frame { background: Some(Fill::Color([0.02, 0.05, 0.1, 1.])), media: Vec::new(), current, previous, progress, transition, previews: Vec::new(), props: None,
            message: None, backdrop: None, scrim: [0., 0., 0., 0.5], backdrop_slides: None, column: Vec::new() }
    }

    struct Booth { r: Renderer, x: Exporter, sent: Sent, there: Player, out: Output, now: f64, picture: Option<(MediaId, Arc<Decode>)>, made: Option<(MediaId, Arc<background::Recipe>)> }

    impl Booth {
        fn new((w, h): (u32, u32)) -> Self {
            let (r, mut there) = (engine(), Player::new(engine()));
            there.place("a", w, h);
            let out = r.output(SIZE.0, SIZE.1);
            Booth { r, x: Exporter::default(), sent: Sent::default(), there, out, now: 10., picture: None, made: None }
        }

        /// The furthest and the average distance between the booth's picture and the browser's, and the size sent.
        fn compare(&mut self, f: &Frame, inner: Option<&Frame>, opacity: f32) -> (u8, f64, usize) {
            self.now += 0.5;
            self.r.update(self.now);
            let (picture, made) = (self.picture.clone(), self.made.clone());
            let known = move |id| picture.as_ref().filter(|p| p.0 == id).map(|p| Known::Picture(p.1.clone()))
                .or(made.as_ref().filter(|m| m.0 == id).map(|m| Known::Made(m.1.clone())));
            let (state, needs) = self.x.state(f, SIZE, self.now, opacity, &|_| inner.map(|f| (f, SIZE, 1.)), &known, &mut self.r).expect("a state");
            self.r.render(&mut self.out, &f.scene());
            if let Some(inner) = inner {
                let mut source = self.r.offscreen_output(SIZE.0, SIZE.1);
                self.r.render(&mut source, &inner.scene());
                let views: Vec<_> = f.previews.iter().map(|p| p.view(Some(&source))).collect();
                self.r.draw_previews(&mut self.out, &views);
            }
            self.r.fade_output(&self.out, opacity);
            let message = self.sent.message("a", Arc::new(Moment { state: Some(state), needs }));
            for bytes in [message.bytes.clone()].into_iter().chain(message.pictures.iter().filter_map(|p| super::picture(p))) { self.there.receive(&bytes, self.now).unwrap(); }
            // The browser is 50 ms behind: this is the same moment
            self.there.tick(self.now + 0.0501);
            if let Some(m) = &self.made { self.there.renderer().finish_made(m.0); }
            let there = self.there.draw("a").map(|o| (o.width, o.height)).expect("drawn");
            let theirs = self.there.read("a");
            let ours = self.r.read_rgba(&self.out, AlphaMode::Opaque);
            if ours == theirs { return (0, 0., message.bytes.len()); }
            let k = (SIZE.0 / there.0) as usize;
            let (w, mut most, mut sum) = (SIZE.0 as usize, 0, 0u64);
            for y in (0..there.1 as usize).step_by(if k > 1 { 5 } else { 1 }) { for x in 0..there.0 as usize { for c in 0..3 {
                let mut a = 0usize;
                for dy in 0..k { for dx in 0..k { a += ours[((y * k + dy) * w + x * k + dx) * 4 + c] as usize; } }
                let d = ((a / (k * k)) as u8).abs_diff(theirs[(y * there.0 as usize + x) * 4 + c]);
                most = most.max(d);
                sum += u64::from(d);
            } } }
            (most, sum as f64 / (there.0 * there.1 * 3) as f64 * if k > 1 { 5. } else { 1. }, message.bytes.len())
        }
    }

    /// A booth runs for days, and a church has thousands of pictures.
    #[test]
    fn pictures_of_long_ago_leave_the_memory() {
        let (mut r, mut x) = (engine(), Exporter::default());
        let known = |id: MediaId| Some(Known::Picture(Arc::new(Decode::of_file(id.to_string()))));
        for id in 0..500 {
            let f = Frame { background: Some(Fill::Media(id)), ..frame(None, None, Transition::Cut, 1.) };
            let (_, needs) = x.state(&f, SIZE, id as f64, 1., &|_| None, &known, &mut r).expect("a state");
            assert!(matches!(&*needs[0], Content::Picture { id: own, .. } if *own == id));
            assert!(x.media.len() <= MEDIA + 1);
        }
    }

    /// Every way slides change, and everything around them.
    #[test]
    fn a_browser_draws_what_the_booth_draws() {
        let (a, b) = (words(1, "Joy to the world, the Lord is come"), words(2, "Let earth receive her King"));
        let mut cases: Vec<(String, Frame)> = Vec::new();
        use {Direction::*, Transition::*};
        for t in [Cut, Dissolve, Fade, FadeThrough([0., 0., 0., 1.]), Wipe(Left), FlyIn(Right), Push(Top), Pull(Bottom), Iris, Cube(Left), Door, Enter(18.),
            Drift { scale: 1.05, dy: 0.01 }, Pattern { mask: Mask::Diamond, inward: true, spokes: 4, rect: [0.1, 0.1, 0.8, 0.8] }] {
            cases.push((format!("{t:?}"), frame(Some(b.clone()), Some(a.clone()), t, 0.4)));
        }
        for g in [TextGroup::Fade, TextGroup::Rise, TextGroup::Line, TextGroup::Word, TextGroup::Character, TextGroup::FocusWords, TextGroup::PopWords, TextGroup::WaveCharacters,
            TextGroup::SlideLines, TextGroup::ZoomLines, TextGroup::LightSweep, TextGroup::UnveilLines, TextGroup::CurtainLines, TextGroup::GatherLines, TextGroup::CascadeLetters,
            TextGroup::SwingWords, TextGroup::BounceWords, TextGroup::FoldWords, TextGroup::ScatterLetters, TextGroup::ElasticLines] {
            cases.push((format!("{g:?}"), frame(Some(b.clone()), Some(a.clone()), Reveal(g, TextOrder::Center), 0.55)));
        }
        for continuity in 1..=6 {
            let held = |mut s: Slide, id| { s.id = id; for e in &mut s.elements { if let Element::Text { style, .. } = e { style.lyric = Some(LyricMotion { phrase: "Lord".into(), accent: continuity, continuity }); } } s };
            cases.push((format!("continuity {continuity}"), frame(Some(held(words(9, "the Lord is come\nLet earth receive"), 20 + continuity as u64)), Some(held(a.clone(), 40 + continuity as u64)), Reveal(TextGroup::Word, TextOrder::Start), 0.3)));
        }
        for kind in [Backdrop::Soften, Backdrop::Scrim, Backdrop::Glass] {
            cases.push((format!("{kind:?}"), Frame { backdrop: Some(kind), background: Some(Fill::Color([0.5, 0.4, 0.3, 1.])), ..frame(Some(words(5, "Glory to God")), Some(words(8, "in the highest")), Dissolve, 0.7) }));
        }
        let verse = |id, y: f32| Verse { slide: words(id, "And heaven and nature sing"), rect: [64., y, 1152., 648.], rows: [y + 260., y + 380.], opacity: [1., 0.6], window: [100., 620.], feather: 80., beyond: [0.1, 0.] };
        cases.push(("column".into(), Frame { column: vec![verse(11, -120.), verse(12, 150.)], ..frame(None, None, Cut, 1.) }));
        let mut stage = words(13, "Next line");
        for e in &mut stage.elements { if let Element::Text { style, .. } = e { style.stage_entry = Some((TextGroup::Word, TextOrder::Start, 0.5)); } }
        stage.elements.push(Element::Layer { slide: Box::new(words(14, "Inside")), size: [1280, 720], rect: [40., 420., 426., 240.] });
        stage.elements.push(Element::RoundedRect { rect: [700., 500., 300., 120.], color: [0.8, 0.2, 0.1, 0.9], radius: 24. });
        cases.push(("stage".into(), frame(Some(stage), None, Cut, 1.)));
        cases.push(("props and message".into(), Frame { props: Some(words(15, "Prop")), message: Some(words(16, "Parking B 1234 XY")), ..frame(Some(a.clone()), None, Cut, 1.) }));
        let (mut same, mut half) = (Booth::new(SIZE), Booth::new((640, 360)));
        for (name, f) in &cases {
            let (most, mean, bytes) = same.compare(f, None, 1.);
            assert!(most <= 2 && mean < 0.02, "{name}: {most} {mean:.3}");
            let (_, small, _) = half.compare(f, None, 1.);
            assert!(small < 1.6, "{name} at half size: {small:.3}");
            println!("{name}: {most} {mean:.4} half {small:.3} {bytes} B");
        }
        let mirror = Frame { previews: vec![StagePreview { screen_id: "led".into(), rect: [100., 60., 640., 360.], overlay: Some(words(17, "Over it")) }], ..frame(Some(words(18, "Stage")), None, Cut, 1.) };
        let (most, mean, _) = same.compare(&mirror, Some(&cases[1].1), 0.5);
        assert!(mean < 0.4, "another screen inside: {most} {mean:.3}");
    }

    /// A slide change as the booth sends it, 60 frames a second, and the browser's own frames next to the booth's.
    /// The words before leave early, and that is not the end of the words that come.
    #[test]
    fn words_come_in_the_same_forward_and_back() {
        let (a, b) = (words(1, "Joy to the world, the Lord is come"), words(2, "Let earth receive her King"));
        for t in [Transition::Reveal(TextGroup::Word, TextOrder::Start), Transition::Enter(18.)] {
            let mut booth = Booth::new((640, 360));
            let mut stream = Stream::open(&format!("forward-and-back-{t:?}"));
            let slot = Slot::subscribe(&format!("forward-and-back-{t:?}"), &Arc::new(tokio::sync::Notify::new())).unwrap();
            let (mut seen, mut clock, mut past) = (0, 20., std::collections::VecDeque::new());
            let mut worst = (0f64, String::new());
            // From the first slide to the second, back, and there again
            for (n, (new, old)) in [(&a, None), (&b, Some(&a)), (&a, Some(&b)), (&b, Some(&a))].into_iter().enumerate() {
                for step in 0..72 {
                    clock += 1. / 60.;
                    let p = (step as f32 / 54.).min(1.);
                    let f = frame(Some(new.clone()), old.filter(|_| t.outgoing_opacity(p) > 0.).cloned(), t, p);
                    booth.r.update(clock);
                    stream.show(booth.x.state(&f, SIZE, clock, 1., &|_| None, &|_| None, &mut booth.r));
                    if let Some((at, moment)) = slot.after(seen) {
                        seen = at;
                        booth.there.receive(&booth.sent.message("a", moment).bytes, clock).unwrap();
                    }
                    booth.r.render(&mut booth.out, &f.scene());
                    let lit = |px: Vec<u8>| px.iter().skip(1).step_by(28).map(|&v| f64::from(v)).sum::<f64>() / (px.len() / 28) as f64;
                    past.push_back(lit(booth.r.read_rgba(&booth.out, AlphaMode::Opaque)));
                    if past.len() > 14 { past.pop_front(); }
                    booth.there.tick(clock);
                    booth.there.draw("a");
                    if n == 0 { continue; }
                    // The browser runs a few frames behind: its light lies between the booth's lately.
                    let there = lit(booth.there.read("a"));
                    let (low, high) = past.iter().fold((f64::MAX, f64::MIN), |(l, h), v| (l.min(*v), h.max(*v)));
                    let off = (there - high).max(low - there);
                    if off > worst.0 { worst = (off, format!("change {n}, frame {step}: {there:.2}, the booth {low:.2} to {high:.2}")); }
                }
            }
            println!("{t:?}: {:.3} {}", worst.0, worst.1);
            assert!(worst.0 < 0.6, "{t:?}: {}", worst.1);
        }
    }

    /// After many slides a browser lets the old ones go, but not those on its other screens.
    #[test]
    fn a_browser_keeps_what_its_other_screens_show() {
        let (mut x, mut r, mut sent, mut there) = (Exporter::default(), engine(), Sent::default(), Player::new(engine()));
        for name in ["a", "b"] { there.place(name, 320, 180); }
        let mut show = |name: &str, t: f64, f: &Frame, there: &mut Player| {
            let (state, needs) = x.state(f, SIZE, t, 1., &|_| None, &|_| None, &mut r).unwrap();
            there.receive(&sent.message(name, Arc::new(Moment { state: Some(state), needs })).bytes, t).unwrap();
            there.tick(t + 0.0501);
            for name in ["a", "b"] { there.draw(name); }
            there.read("b")
        };
        let first = show("b", 1., &frame(Some(words(1, "This one stays")), None, Transition::Cut, 1.), &mut there);
        let word = Transition::Reveal(TextGroup::Word, TextOrder::Start);
        for n in 0..KEEP_SLIDES as u64 * 2 {
            let f = frame(Some(words(10 + n % 90, "Another")), Some(words(10 + (n + 1) % 90, "One before")), word, 0.2);
            assert!(show("a", 2. + n as f64, &f, &mut there) == first, "after {n} slides");
        }
    }

    #[test]
    fn a_browser_draws_the_pictures_and_the_moving_background_of_the_booth() {
        let file = std::env::temp_dir().join(format!("scene-{}.png", std::process::id()));
        image::RgbaImage::from_fn(400, 300, |x, y| image::Rgba([(x / 2) as u8, (y / 2) as u8, 90, if x < 200 { 255 } else { 120 }])).save(&file).unwrap();
        let mut booth = Booth::new(SIZE);
        let decode = Arc::new(Decode::of_file(file.to_string_lossy().into_owned()));
        let img = decode.decode().unwrap().0;
        std::fs::read(&file).unwrap();
        let id = booth.r.upload_image(img.width(), img.height(), &img);
        booth.picture = Some((id, decode));
        let recipe = Arc::new(background::ready("gunung-pagi").unwrap().recipe.clone());
        let made = booth.r.add_made(recipe.clone());
        booth.r.finish_made(made);
        booth.made = Some((made, recipe));
        let mut slide = words(3, "Silent night");
        slide.elements.insert(0, Element::Image { media: id, rect: [60., 40., 400., 300.] });
        for t in 0..3 {
            let f = Frame { background: Some(Fill::Living(made, [0., 0.])), ..frame(Some(slide.clone()), None, Transition::Cut, 1.) };
            let (most, mean, bytes) = booth.compare(&f, None, 1.);
            println!("background at {t}: {most} {mean:.3} {bytes} B");
            assert!(mean < 1.5, "{t}: {most} {mean:.3}");
        }
        std::fs::remove_file(&file).ok();
    }

    #[test]
    fn only_what_changes_is_sent() {
        let mut stream = Stream::open("only-changes");
        let ready = Arc::new(tokio::sync::Notify::new());
        let slot = Slot::subscribe("only-changes", &ready).unwrap();
        let (mut x, mut r) = (Exporter::default(), engine());
        let mut show = |t: f64, f: &Frame| { stream.show(x.state(f, SIZE, t, 1., &|_| None, &|_| None, &mut r)); slot.after(0).map(|(n, m)| (n, m.state.clone())) };
        let (a, b) = (words(1, "One"), words(2, "Two"));
        assert_eq!(show(1., &frame(Some(a.clone()), None, Transition::Cut, 1.)).unwrap().0, 1);
        assert_eq!(show(2., &frame(Some(a.clone()), None, Transition::Cut, 1.)).unwrap().0, 1, "nothing changed");
        assert_eq!(show(3., &frame(Some(b.clone()), Some(a.clone()), Transition::Dissolve, 0.02)).unwrap().0, 2);
        assert_eq!(show(3.016, &frame(Some(b.clone()), Some(a.clone()), Transition::Dissolve, 0.05)).unwrap().0, 2, "the browser draws what is between");
        assert_eq!(show(3.05, &frame(Some(b.clone()), Some(a), Transition::Dissolve, 0.1)).unwrap().0, 3);
        assert_eq!(show(3.06, &frame(Some(b), None, Transition::Dissolve, 1.)).unwrap().0, 4, "the end does not wait");
        // A video: nothing for a browser to draw, so this screen goes back to pictures
        let (n, state) = show(4., &Frame { background: Some(Fill::Media(7)), ..frame(None, None, Transition::Cut, 1.) }).unwrap();
        assert!(n == 5 && state.is_none());
    }
}
