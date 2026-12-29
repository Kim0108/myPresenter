//! Probe: the booth's drawing engine in a browser, one canvas per output.
use renderer::*;
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub struct Booth { r: Renderer, views: Vec<(Output, Display)>, slides: Vec<Slide>, made: MediaId }

#[wasm_bindgen]
impl Booth {
    pub async fn open(font: Vec<u8>, recipe: String) -> Result<Booth, String> {
        console_error_panic_hook::set_once();
        let mut r = Renderer::new_web(font).await?;
        let made = r.add_made(std::sync::Arc::new(background::Recipe::parse(&recipe)?));
        let slides = ["Joy to the world,\nthe Lord is come", "Let earth receive\nher King", "Let every heart\nprepare Him room"].iter().enumerate().map(|(n, t)| Slide {
            id: n as u64 + 1,
            elements: vec![Element::Text { text: t.to_string(), font: "Noto Sans".into(), bold: true, italic: false, wrap: true, shrink: true,
                align: HAlign::Center, valign: VAlign::Middle, rect: [53., 80., 533., 200.], max_size: 43., style: Style { lyric: None, stage_entry: None, min_scale: 0.5, fill: [1.; 4], outline: [0.; 4], outline_width: 0., shadow: [0., 0., 0., 0.6], shadow_offset: [0., 1.], shadow_blur: 4.,
                    band: [0.; 4], band_shape: None, band_mode: BandMode::Box } }],
        }).collect();
        Ok(Booth { r, views: vec![], slides, made })
    }
    pub fn add(&mut self, canvas: web_sys::HtmlCanvasElement) -> Result<(), String> {
        let (w, h) = (canvas.width(), canvas.height());
        // SAFETY: the page keeps the canvas.
        let d = unsafe { self.r.display(canvas, w, h) }?;
        self.views.push((self.r.output(w, h), d));
        Ok(())
    }
    /// A new slide every two seconds with a 0.6 s dissolve over a moving background.
    pub fn draw(&mut self, t: f64) -> u32 {
        let mut shown = 0;
        self.r.update(t);
        let n = (t / 2.) as usize;
        let (now, before) = (&self.slides[n % 3], &self.slides[(n + 2) % 3]);
        let progress = ((t % 2.) / 0.6).min(1.) as f32;
        for (out, d) in &mut self.views {
            self.r.render(out, &Scene { background: Some(Fill::Media(self.made)), slide_media: &[],
                slide: SlideState { current: Some(now), previous: Some(before), progress, transition: Transition::Dissolve },
                props: None, message: None, backdrop: None, column: &[] });
            shown += self.r.present(d, out, [255, 0, 0]) as u32;
        }
        shown
    }
}
