//! The booth's own drawing engine in a browser. It runs in a worker (`worker.js`), takes what the booth
//! sends, and draws each preview on the canvases of the page.
use renderer::{Display, Fill, Renderer, Transition, player::{Player, Told, files}, wire::{self, Packet, State}};
use std::collections::HashMap;
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
extern "C" { fn drawn(run: u32); }

#[wasm_bindgen]
pub struct Booth { player: Player, canvases: HashMap<String, Canvas>, drawn: Vec<String> }

struct Canvas { display: Display, preview: String, size: (u32, u32), told: bool }

#[wasm_bindgen]
impl Booth {
    pub async fn open() -> Result<Booth, String> {
        console_error_panic_hook::set_once();
        Ok(Booth { player: Player::new(Renderer::new_web().await?), canvases: HashMap::new(), drawn: Vec::new() })
    }

    /// The scene format this engine reads: the booth has to send the same.
    pub fn format() -> u32 { renderer::wire::SCENE_FORMAT }

    /// A message of the booth. Return the canvases switching back to pictures.
    pub fn receive(&mut self, bytes: &[u8], now: f64) -> Result<Vec<String>, String> {
        let mut pictures = Vec::new();
        for told in self.player.receive(bytes, now)? {
            if let Told::Pictures(name) = told {
                for (id, canvas) in &mut self.canvases {
                    if canvas.preview == name {
                        canvas.told = false;
                        pictures.push(id.clone());
                    }
                }
            }
        }
        Ok(pictures)
    }

    /// The previews that the booth still sends.
    pub fn keep(&mut self, previews: Vec<String>) { self.player.keep(&previews); }

    /// Draws the preview `preview` on this canvas.
    pub fn place(&mut self, id: String, preview: &str, canvas: web_sys::OffscreenCanvas) -> Result<(), String> {
        let (w, h) = (canvas.width().max(16), canvas.height().max(16));
        // SAFETY: the display keeps the canvas itself.
        let display = unsafe { self.player.renderer().display(canvas, w, h) }?;
        self.player.place(&id, w, h);
        self.canvases.insert(id.clone(), Canvas { display, preview: String::new(), size: (w, h), told: false });
        self.follow(&id, preview);
        Ok(())
    }

    /// The canvas shows another preview.
    pub fn follow(&mut self, id: &str, preview: &str) {
        self.player.follow(id, preview);
        if let Some(c) = self.canvases.get_mut(id) { (c.preview, c.told) = (preview.into(), false); }
    }

    /// The canvas has another size on the page now.
    pub fn resize(&mut self, id: &str, w: u32, h: u32) {
        let Some(c) = self.canvases.get_mut(id) else { return };
        if c.size == (w, h) || w < 16 || h < 16 { return; }
        c.size = (w, h);
        self.player.renderer().resize_display(&mut c.display, w, h);
        self.player.place(id, w, h);
    }

    pub fn remove(&mut self, id: &str) {
        self.canvases.remove(id);
        self.player.remove(id);
    }

    /// Draws what changed, once per frame. Returns the canvases that are complete for the first time.
    pub fn draw(&mut self, now: f64) -> Result<Vec<String>, String> {
        if self.player.renderer().lost() { return Err("the graphics card went away".into()); }
        if let Some(what) = self.refused() { return Err(what); }
        self.player.tick(now);
        let mut ready = Vec::new();
        self.drawn.clear();
        for (id, c) in &mut self.canvases {
            if !self.player.show(id, &mut c.display) { continue; }
            if !c.told && self.player.complete(id) { c.told = true; ready.push(id.clone()); }
            if c.told { self.drawn.push(id.clone()); }
        }
        Ok(ready)
    }

    /// What the graphics card refused. Another try would end the same.
    pub fn refused(&mut self) -> Option<String> { self.player.renderer().refused() }

    /// The backgrounds of the app, and a message that puts one of them on the preview `name`: a check draws them all.
    pub fn backgrounds() -> Vec<String> { background::CATALOG.ready.iter().map(|r| r.id.clone()).collect() }
    pub fn background(name: String, id: &str, number: u32, now: f64) -> Vec<u8> {
        let recipe = &background::ready(id).expect("a background of the app").recipe;
        let state = State { time: now, width: 1920, height: 1080, background: Some(Fill::Living(number as usize, [0.; 2])), media: Vec::new(), current: None, previous: None,
            progress: 1., transition: Transition::Cut, props: None, message: None, backdrop: None, scrim: [0.; 4], backdrop_slides: None, column: Vec::new(), opacity: 1., views: Vec::new() };
        wire::pack(&[Packet::Made(number as usize, serde_json::to_string(recipe).expect("recipe"), 0., Vec::new()), Packet::Screen(name, Box::new(state))])
    }

    /// The complete canvases that the last [`Booth::draw`] painted.
    pub fn drawn(&self) -> Vec<String> { self.drawn.clone() }

    /// Paints the canvas in the next [`Booth::draw`], also when nothing on it changes.
    pub fn again(&mut self, id: &str) { self.player.again(id); }

    /// Calls `drawn(run)` of the worker once the graphics card has finished what [`Booth::draw`] gave it.
    pub fn finish(&mut self, run: u32) { self.player.renderer().when_done(move || drawn(run)); }

    /// Files that a background needs, by their name beside this program.
    pub fn wants(&self) -> Vec<String> { files::wanted() }
    pub fn give(&self, name: String, bytes: Vec<u8>) { files::give(name, bytes); }
}
