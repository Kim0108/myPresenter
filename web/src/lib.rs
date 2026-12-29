//! The booth's own drawing engine in a browser. It runs in a worker (`worker.js`), takes what the booth
//! sends, and draws each preview on the canvas of the page.
use renderer::{Display, Renderer, player::{Player, Told, files}};
use std::collections::HashMap;
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub struct Booth { player: Player, canvases: HashMap<String, Canvas> }

struct Canvas { display: Display, size: (u32, u32), told: bool }

#[wasm_bindgen]
impl Booth {
    pub async fn open() -> Result<Booth, String> {
        console_error_panic_hook::set_once();
        Ok(Booth { player: Player::new(Renderer::new_web().await?), canvases: HashMap::new() })
    }

    /// The scene format this engine reads: the booth has to send the same.
    pub fn format() -> u32 { renderer::wire::SCENE_FORMAT }

    /// A message of the booth. Returns the previews that come as pictures from now on.
    pub fn receive(&mut self, bytes: &[u8], now: f64) -> Result<Vec<String>, String> {
        Ok(self.player.receive(bytes, now)?.into_iter().filter_map(|told| match told {
            Told::Pictures(name) => {
                if let Some(c) = self.canvases.get_mut(&name) { c.told = false; }
                Some(name)
            }
            Told::Drawn(_) => None,
        }).collect())
    }

    /// Draws the preview `name` on this canvas.
    pub fn place(&mut self, name: String, canvas: web_sys::OffscreenCanvas) -> Result<(), String> {
        let (w, h) = (canvas.width().max(16), canvas.height().max(16));
        // SAFETY: the display keeps the canvas itself.
        let display = unsafe { self.player.renderer().display(canvas, w, h) }?;
        self.player.place(&name, w, h);
        self.canvases.insert(name, Canvas { display, size: (w, h), told: false });
        Ok(())
    }

    /// The canvas has another size on the page now.
    pub fn resize(&mut self, name: &str, w: u32, h: u32) {
        let Some(c) = self.canvases.get_mut(name) else { return };
        if c.size == (w, h) || w < 16 || h < 16 { return; }
        c.size = (w, h);
        self.player.renderer().resize_display(&mut c.display, w, h);
        self.player.place(name, w, h);
    }

    pub fn remove(&mut self, name: &str) {
        self.canvases.remove(name);
        self.player.remove(name);
    }

    /// Draws what changed, once per frame. Returns the previews that are complete for the first time.
    pub fn draw(&mut self, now: f64) -> Vec<String> {
        self.player.tick(now);
        let mut ready = Vec::new();
        for (name, c) in &mut self.canvases {
            if !self.player.show(name, &mut c.display) { continue; }
            if !c.told && self.player.complete(name) { c.told = true; ready.push(name.clone()); }
        }
        ready
    }

    /// Files that a background needs, by the name under this program's folder.
    pub fn wants(&self) -> Vec<String> { files::wanted() }
    pub fn give(&self, name: String, bytes: Vec<u8>) { files::give(name, bytes); }
}
