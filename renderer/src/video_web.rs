//! Video in a browser. The browser decodes it; until that is connected no source opens.

use std::thread::JoinHandle;

pub enum VideoTexture {}

impl Clone for VideoTexture {
    fn clone(&self) -> Self { match *self {} }
}

impl VideoTexture {
    pub fn y_plane(&self) -> Plane { match *self {} }
    pub fn uv_plane(&self) -> Plane { match *self {} }
}

pub enum Plane {}

impl Plane {
    pub fn create_view(&self, _: Option<()>) -> wgpu::TextureView { match *self {} }
}

pub enum Pixels {
    Nv12 { y: Vec<u8>, uv: Vec<u8> },
    Rgba(Vec<u8>),
    Bc3(Vec<u8>),
    Gpu(VideoTexture),
}

#[derive(Clone)]
pub struct HwVideo {}

pub struct Frame {
    pub width: u32,
    pub height: u32,
    pub pixels: Pixels,
    pub time: f64,
    pub bt601: bool,
    pub full_range: bool,
}

#[derive(Clone, Copy)]
pub(super) enum Storage { Nv12, Rgba, Gpu, Bc3 }

pub struct VideoSource {
    pub info: String,
    pub size: (u32, u32),
    pub has_alpha: bool,
    pub accelerated: bool,
    pub(super) storage: Storage,
    pub rotation: u8,
    pub late: u64,
}

impl VideoSource {
    pub fn open(_: &std::path::Path, _: f64, _: Option<HwVideo>) -> Result<Self, String> { Err("no video in the browser yet".into()) }
    pub fn retire(self) -> Option<JoinHandle<()>> { None }
    pub fn epoch(&self) -> Option<f64> { None }
    pub fn failed(&self) -> bool { false }
    pub fn end(&self) -> Option<f64> { None }
    pub fn is_live(&self) -> bool { false }
    pub fn has_frame(&self) -> bool { false }
    pub fn prime(&mut self) -> Option<&Frame> { None }
    pub fn frame_at(&mut self, _: f64) -> Option<&Frame> { None }
}
