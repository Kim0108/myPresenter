//! Draws the screens of a booth somewhere else, in a browser: takes what the booth sends (`wire.rs`),
//! follows its clock a moment later, and draws every frame in between by itself.
use super::*;
use std::collections::VecDeque;
use wire::{Packet, State, View};

/// How far behind the booth the pictures run at least and at most, in seconds: long enough to know the
/// next moment before it is due, also when the line is uneven.
const BEHIND: [f64; 2] = [0.05, 0.4];
/// Moments kept per screen. A hidden page draws nothing, and does not fill the memory either.
const COMING: usize = 240;

/// The booth's clock as seen from here, by the messages that arrived fastest.
#[derive(Default)]
struct Clock { lead: Option<f64>, late: f64, at: Option<(f64, f64)> }

impl Clock {
    /// A message of the booth's time `time` arrived at `now`.
    fn heard(&mut self, time: f64, now: f64) {
        let gap = now - time;
        let lead = self.lead.get_or_insert(gap);
        // Another booth clock, or a computer that slept.
        if gap - *lead > 5. { *lead = gap; self.at = None; }
        *lead = if gap < *lead { gap } else { *lead + (gap - *lead) * 0.002 };
        self.late = (gap - *lead).max(self.late * 0.98);
    }

    /// The booth's time to draw at `now`. It never runs back and catches up without a jump.
    fn time(&mut self, now: f64) -> Option<f64> {
        let goal = now - self.lead? - (self.late + 0.02).clamp(BEHIND[0], BEHIND[1]);
        let time = match self.at {
            Some((before, at)) if (goal - at - (now - before)).abs() < 0.5 => {
                let step = (now - before).max(0.);
                at + step + (goal - at - step).clamp(-0.1 * step, 0.1 * step)
            }
            _ => goal,
        };
        self.at = Some((now, time));
        Some(time)
    }
}

/// What a preview of the booth shows, and what it shows next.
#[derive(Default)]
struct Feed { coming: VecDeque<State>, now: Option<State> }

/// A picture in the page. Two can follow the same preview, such as one in a window of its own.
struct Screen {
    feed: String,
    out: Output,
    views: Vec<Output>,
    /// The last background that was ready, while the next one is on its way.
    background: Option<Fill>,
    drawn: Option<State>,
}

pub struct Player {
    r: Renderer,
    glyphs: HashMap<u32, u32>,
    feeds: HashMap<String, Feed>,
    screens: HashMap<String, Screen>,
    clock: Clock,
    time: f64,
    /// Something arrived that a still screen may have waited for.
    fresh: bool,
}

/// What a message means for the page around the pictures.
#[derive(Debug, PartialEq)]
pub enum Told { Drawn(String), Pictures(String) }

impl Player {
    pub fn new(mut r: Renderer) -> Self {
        // Media keep the number they have at the booth. The renderer counts its own from far above.
        r.next_media = 1 << 30;
        Player { r, glyphs: HashMap::new(), feeds: HashMap::new(), screens: HashMap::new(), clock: Clock::default(), time: 0., fresh: false }
    }

    pub fn renderer(&mut self) -> &mut Renderer { &mut self.r }

    /// A message of the booth that arrived at `now` (seconds on the page's clock).
    pub fn receive(&mut self, bytes: &[u8], now: f64) -> Result<Vec<Told>, String> {
        let mut told = Vec::new();
        for packet in wire::unpack(bytes)? {
            self.fresh = true;
            match packet {
                Packet::Clear => {
                    self.r.forget_all();
                    self.glyphs.clear();
                    self.feeds.clear();
                }
                Packet::Forget(keys) => self.r.forget_slides(&keys),
                Packet::Glyph(id, curves) => { let at = self.r.add_curves(curves); self.glyphs.insert(id, at); }
                Packet::Slide(key, slide) => self.r.add_slide(key, slide, |g| self.glyphs.get(&g).copied()),
                Packet::Entrance(key, entrance) => self.r.add_entrance(key, entrance, |g| self.glyphs.get(&g).copied()),
                Packet::Made(id, recipe, clock, phases) => {
                    let recipe = std::sync::Arc::new(::background::Recipe::parse(&recipe)?);
                    if matches!(self.r.media.get(&id), Some(Media::Made(_))) { self.r.set_made(id, recipe); } else {
                        let made = self.r.add_made(recipe);
                        self.replace(id, made);
                    }
                    self.r.set_made_clock(id, clock, &phases);
                }
                Packet::Image(id, file) => {
                    let image = image::load_from_memory(&file).map_err(|e| e.to_string())?.into_rgba8();
                    let image = self.r.upload_image(image.width(), image.height(), &image);
                    self.replace(id, image);
                    // Slides that were drawn without it
                    self.r.discard_layers();
                }
                Packet::File(name, bytes) => files::give(name, bytes),
                Packet::Screen(name, state) => {
                    self.clock.heard(state.time, now);
                    told.push(Told::Drawn(name.clone()));
                    let feed = self.feeds.entry(name).or_default();
                    if feed.coming.len() >= COMING { feed.coming.pop_front(); }
                    feed.coming.push_back(*state);
                }
                Packet::Pictures(name) => {
                    self.feeds.remove(&name);
                    told.push(Told::Pictures(name));
                }
            }
        }
        Ok(told)
    }

    fn replace(&mut self, id: MediaId, own: MediaId) {
        self.r.unload(id);
        if let Some(media) = self.r.media.remove(&own) { self.r.media.insert(id, media); }
    }

    /// The picture `name` has this size from now on.
    pub fn place(&mut self, name: &str, width: u32, height: u32) {
        let out = self.r.output(width.max(16), height.max(16));
        match self.screens.get_mut(name) {
            Some(screen) => { screen.out = out; screen.views.clear(); screen.drawn = None; }
            None => { self.screens.insert(name.into(), Screen { feed: name.into(), out, views: Vec::new(), background: None, drawn: None }); }
        }
    }

    /// The picture `name` shows the preview `feed`. It keeps what it shows until that one arrives.
    pub fn follow(&mut self, name: &str, feed: &str) {
        if let Some(screen) = self.screens.get_mut(name) && screen.feed != feed { screen.feed = feed.into(); screen.drawn = None; }
    }

    /// Draws the picture `name` the next time, also when nothing on it changed.
    pub fn again(&mut self, name: &str) { if let Some(screen) = self.screens.get_mut(name) { screen.drawn = None; } }

    /// The previews that the booth still sends.
    pub fn keep(&mut self, feeds: &[String]) { self.feeds.retain(|name, _| feeds.contains(name)); }

    pub fn remove(&mut self, name: &str) { self.screens.remove(name); }

    /// Moves the clock and the backgrounds to `now`. Once per frame, before [`Player::draw`].
    pub fn tick(&mut self, now: f64) {
        if let Some(time) = self.clock.time(now) { self.time = time; }
        self.r.update(self.time);
        self.r.begin_cache_frame();
        let fresh = std::mem::take(&mut self.fresh);
        for feed in self.feeds.values_mut() {
            while feed.coming.front().is_some_and(|s| s.time <= self.time) || (feed.now.is_none() && !feed.coming.is_empty()) { feed.now = feed.coming.pop_front(); }
        }
        if fresh { for screen in self.screens.values_mut() { screen.drawn = None; } }
    }

    /// The screen at this moment, or None while nothing on it changed.
    pub fn draw(&mut self, name: &str) -> Option<&Output> {
        let mut screen = self.screens.remove(name)?;
        let drew = self.draw_screen(&mut screen);
        let screen = self.screens.entry(name.into()).or_insert(screen);
        drew.then_some(&screen.out)
    }

    /// Draws the screen when something on it changed, and shows it.
    pub fn show(&mut self, name: &str, display: &mut Display) -> bool {
        if self.draw(name).is_none() { return false; }
        let shown = self.r.present(display, &self.screens[name].out, [0, 0, 0]);
        // A still may get no more messages. Retry it after a lost or resized surface.
        if !shown { self.again(name); }
        shown
    }

    /// Whether every background and picture of the screen is here.
    pub fn complete(&self, name: &str) -> bool {
        let Some(state) = self.screens.get(name).and_then(|s| self.feeds.get(&s.feed)?.now.as_ref()) else { return false };
        fn all(p: &Player, s: &State) -> bool {
            s.background.is_none_or(|b| p.fill_ready(b)) && s.media.iter().all(|m| p.here(m.0)) && s.views.iter().all(|v| v.source.as_ref().is_none_or(|s| all(p, s)))
        }
        all(self, state)
    }


    /// The pixels of a screen, for checks.
    #[cfg(not(target_arch = "wasm32"))]
    pub fn read(&self, name: &str) -> Vec<u8> { self.r.read_rgba(&self.screens[name].out, AlphaMode::Opaque) }

    fn draw_screen(&mut self, screen: &mut Screen) -> bool {
        let Some(Feed { now: Some(now), coming }) = self.feeds.get(&screen.feed) else { return false };
        let next = coming.front();
        let state = next.and_then(|n| now.toward(n, (((self.time - now.time) / (n.time - now.time).max(1e-6)).clamp(0., 1.)) as f32)).unwrap_or_else(|| now.clone());
        if !self.moving(&state) && screen.drawn.as_ref().is_some_and(|d| d.same(&state)) { return false; }
        if let Some(b) = state.background && self.fill_ready(b) { screen.background = Some(b); }
        let mut shown = state.clone();
        if shown.background.is_some_and(|b| !self.fill_ready(b)) { shown.background = screen.background.or(Some(Fill::Color([0., 0., 0., 1.]))); }
        self.compose_state(&mut screen.out, &mut screen.views, &shown);
        screen.drawn = Some(state);
        true
    }

    fn here(&self, id: MediaId) -> bool {
        match self.r.media.get(&id) { Some(Media::Made(_)) => self.r.made_ready(id), found => found.is_some() }
    }

    fn fill_ready(&self, fill: Fill) -> bool {
        match fill {
            Fill::Color(_) => true,
            Fill::Media(id) | Fill::Living(id, _) => self.here(id),
            Fill::Blend(from, to, ..) => self.here(from) || self.here(to),
        }
    }

    fn moving(&self, state: &State) -> bool {
        matches!(&state.background, Some(Fill::Living(..) | Fill::Blend(..)))
            || matches!(&state.background, Some(Fill::Media(id)) if self.r.is_moving(*id))
            || state.views.iter().any(|v| v.source.as_ref().is_some_and(|s| self.moving(s)))
    }

    /// A state of the booth on an output of any size.
    fn compose_state(&mut self, out: &mut Output, views: &mut Vec<Output>, state: &State) {
        let k = out.width as f32 / state.width.max(1) as f32;
        let area = |r: [f32; 4]| r.map(|v| v * k);
        let mut sources = Vec::new();
        for (n, View { source, rect, .. }) in state.views.iter().enumerate() {
            let [w, h] = [rect[2], rect[3]].map(|v| (v * k).round().max(16.) as u32);
            if views.get(n).is_none_or(|v| (v.width, v.height) != (w, h)) {
                views.truncate(n);
                views.push(self.r.offscreen_output(w, h));
            }
            let Some(source) = source else { sources.push(false); continue };
            // A screen inside a screen inside this one stays empty, as in the booth.
            let mut view = views.swap_remove(n);
            self.compose_state(&mut view, &mut Vec::new(), &State { views: Vec::new(), ..(**source).clone() });
            views.push(view);
            let last = views.len() - 1;
            views.swap(n, last);
            sources.push(true);
        }
        let slide = |s: Option<wire::Shown>| s.map(|s| s.slide());
        let (current, previous, props, message) = (slide(state.current), slide(state.previous), slide(state.props), slide(state.message));
        let behind = state.backdrop_slides.map(|(c, p)| (slide(c), slide(p)));
        let column: Vec<Verse> = state.column.iter().map(|v| Verse {
            slide: v.slide.slide(), rect: area(v.rect), rows: v.rows.map(|r| r * k), opacity: v.opacity,
            window: v.window.map(|r| r * k), feather: v.feather * k, beyond: v.beyond,
        }).collect();
        let slide_media: Vec<_> = state.media.iter().map(|m| (m.0, area(m.1), m.2)).collect();
        let scene = Scene {
            background: state.background,
            slide_media: &slide_media,
            slide: SlideState {
                current: current.as_ref(), previous: previous.as_ref(), progress: state.progress,
                transition: match state.transition { Transition::Enter(rise) => Transition::Enter(rise * k), t => t },
            },
            props: props.as_ref(), message: message.as_ref(),
            backdrop: state.backdrop.map(|kind| {
                let (c, p) = behind.as_ref().map_or((current.as_ref(), previous.as_ref()), |(c, p)| (c.as_ref(), p.as_ref()));
                TextBackdrop { kind, current: c, previous: p, progress: state.progress, color: state.scrim }
            }),
            column: &column,
        };
        self.r.render(out, &scene);
        if !state.views.is_empty() {
            let overlays: Vec<_> = state.views.iter().map(|v| slide(v.overlay)).collect();
            let list: Vec<_> = state.views.iter().enumerate().map(|(n, v)| StageView {
                source: sources[n].then(|| &views[n]), rect: area(v.rect), overlay: overlays[n].as_ref(),
            }).collect();
            self.r.draw_previews(out, &list);
        }
        self.r.fade_output(out, state.opacity);
    }
}

/// Files that a background in a browser asks for. The page fetches them by name and hands them over.
pub mod files {
    use std::{collections::HashMap, sync::{Arc, LazyLock, Mutex}};

    /// None: asked for, not here yet.
    static FILES: LazyLock<Mutex<HashMap<String, Option<Arc<Vec<u8>>>>>> = LazyLock::new(Default::default);

    pub fn give(name: String, bytes: Vec<u8>) { FILES.lock().unwrap().insert(name, Some(Arc::new(bytes))); }

    /// The file, or None and it is asked for.
    pub fn read(name: &str) -> Option<Arc<Vec<u8>>> { FILES.lock().unwrap().entry(name.into()).or_default().clone() }

    /// What is asked for and not here yet.
    pub fn wanted() -> Vec<String> { FILES.lock().unwrap().iter().filter(|f| f.1.is_none()).map(|f| f.0.clone()).collect() }

    /// Backgrounds keep what they made of a file on the graphics card.
    pub fn used(name: &str) { FILES.lock().unwrap().remove(name); }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_clock_runs_evenly_behind_an_uneven_line() {
        let (mut c, mut last) = (Clock::default(), 0.);
        for n in 0..600 {
            let booth = 100. + n as f64 / 60.;
            // 80 ms on the way, and every seventh message 60 ms later
            if n % 3 == 0 { c.heard(booth, booth - 90. + 0.08 + if n % 7 == 0 { 0.06 } else { 0. }); }
            let t = c.time(booth - 90. + 0.08).unwrap();
            if n > 120 {
                assert!((0.012..0.021).contains(&(t - last)), "step {}", t - last);
                assert!((0.05..0.12).contains(&(booth - t)), "behind {}", booth - t);
            }
            last = t;
        }
    }
}
