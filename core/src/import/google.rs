//! Google Slides. Its public page tells more than Canva's: every click, how long its effects last, and
//! which video or sound starts with it. Videos and sounds play from their own files, never from a recording.
use super::*;
use ffmpeg_next as av;
use serde::Deserialize;
use std::{fs, io::Read, time::Duration};

const FAILED: &str = "Canva: media";
/// The kinds of file that we make: a video, a video that MP4 cannot hold, and a sound.
pub(super) const FILES: [&str; 3] = ["mp4", "mkv", "mka"];
/// A video of an hour in Full HD. Longer files belong on a card of their own.
const LIMIT: u64 = 2 * 1024 * 1024 * 1024;

#[derive(Deserialize, Debug, Clone, PartialEq)]
pub(super) struct Page {
    pub(super) id: String,
    /// Milliseconds of motion when the page arrives, then of each click.
    pub(super) presses: Vec<f64>,
    pub(super) media: Vec<Media>,
}

#[derive(Deserialize, Debug, Clone, PartialEq)]
pub(super) struct Media {
    id: String,
    youtube: bool,
    pub(super) sound: bool,
    /// Left, top, width and height on a slide of 1920 by 1080.
    pub(super) place: [f32; 4],
    start: f64,
    end: f64,
    mute: bool,
    /// The click that starts it, 0 with the page. None waits until someone clicks on it.
    pub(super) at: Option<usize>,
    #[serde(default = "full")]
    pub(super) volume: f32,
    /// A sound that goes on when the next page comes.
    #[serde(default)]
    pub(super) stays: bool,
    #[serde(default)]
    pub(super) looping: bool,
}

fn full() -> f32 { 100. }

impl Media {
    pub(super) fn play(&self) -> canva::Play {
        canva::Play { place: (!self.sound).then_some(self.place), volume: self.volume.clamp(0., 100.) as u32, looping: self.looping }
    }
}

impl Page {
    /// The same picture whether the viewer arrives from the page before or opens here. Effects that
    /// start by themselves would play again.
    fn calm(&self) -> bool {
        self.presses.first().is_none_or(|ms| *ms == 0.)
    }

    /// About how long the capture takes, in milliseconds. Each frame takes three times its own time.
    pub(super) fn work(&self) -> f64 {
        self.presses.iter().map(|ms| 200. + 3. * ms).sum()
    }
}

/// Where other windows begin: equal work for each, on a page that looks the same from both sides.
pub(super) fn cuts(pages: &[Page], count: usize) -> Vec<(u64, String)> {
    let total: f64 = pages.iter().map(Page::work).sum();
    let mut cuts = vec![(1, String::new())];
    let mut done = 0.;
    // The last page stays with the window before it, which also finds the end of the deck.
    for (i, page) in pages.iter().enumerate().take(pages.len().saturating_sub(1)) {
        if i > 0 && page.calm() && cuts.len() < count && done >= total * cuts.len() as f64 / count as f64 {
            cuts.push((i as u64 + 1, format!("slide=id.{}", page.id)));
        }
        done += page.work();
    }
    cuts
}

/// Get one video or sound and make it ready to play: one file, without the parts the author cut off.
pub(super) fn fetch(media: &Media, folder: &Path, name: &str) -> Result<PathBuf, &'static str> {
    let safe = (8..=128).contains(&media.id.len()) && media.id.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'));
    if !safe { return Err(FAILED); }
    // The capture began again, and this file already arrived.
    if let Some(out) = FILES.iter().map(|ext| folder.join(format!("{name}.{ext}"))).find(|f| f.is_file()) { return Ok(out); }
    let raw = folder.join(format!("{name}.part"));
    fs::create_dir_all(&raw).map_err(|_| FAILED)?;
    let result = (|| {
        let (picture, sound) = if media.youtube {
            crate::music::video(&raw, &media.id, !media.mute).map_err(|why| { eprintln!("Google Slides video: {why}"); FAILED })?
        } else {
            let file = raw.join("file");
            drive(&media.id, &file)?;
            (file.clone(), (!media.mute).then_some(file))
        };
        let end = (media.end > media.start).then_some(media.end);
        let picture = (!media.sound).then_some(&picture);
        // MP4 holds the exact start of a cut. It cannot hold each kind of video that Drive accepts, but MKV can.
        let mut why = av::Error::Unknown;
        for ext in if media.sound { &FILES[2..] } else { &FILES[..2] } {
            let out = folder.join(format!("{name}.{ext}"));
            match join(picture, sound.as_ref(), media.start, end, &out) {
                Ok(()) => return Ok(out),
                Err(e) => { let _ = fs::remove_file(&out); why = e; }
            }
        }
        eprintln!("Google Slides media: {why}");
        Err(FAILED)
    })();
    let _ = fs::remove_dir_all(&raw);
    result
}

/// A shared file in Google Drive. A page of text in its place asks for an account.
fn drive(id: &str, to: &Path) -> Result<(), &'static str> {
    let url = format!("https://drive.usercontent.google.com/download?id={id}&export=download&confirm=t");
    let mut reply = super::import_agent().get(&url).config()
        .timeout_global(Some(Duration::from_secs(240))).build().call().map_err(|_| FAILED)?;
    let page = reply.headers().get("content-type").and_then(|v| v.to_str().ok()).is_none_or(|t| t.starts_with("text/"));
    if !reply.status().is_success() || page { return Err(FAILED); }
    let mut file = fs::File::create_new(to).map_err(|_| FAILED)?;
    let size = std::io::copy(&mut reply.body_mut().as_reader().take(LIMIT + 1), &mut file).map_err(|_| FAILED)?;
    if size == 0 || size > LIMIT { return Err(FAILED); }
    Ok(())
}

/// Put the picture and the sound in one file without a new encode. A cut at the start keeps the
/// frames from the last full picture before it, and the file says where to begin.
fn join(picture: Option<&PathBuf>, sound: Option<&PathBuf>, start: f64, end: Option<f64>, out: &Path) -> Result<(), av::Error> {
    av::init()?;
    let mut inputs = vec![];
    for (file, kind) in [(picture, av::media::Type::Video), (sound, av::media::Type::Audio)] {
        let Some(file) = file else { continue };
        let mut input = av::format::input(file)?;
        match input.streams().best(kind).map(|s| s.index()) {
            Some(index) => {
                if start > 0. { input.seek((start * 1000.) as i64, ..(start * 1000.) as i64)?; }
                inputs.push((input, index));
            }
            // A silent video still plays. A sound without a sound does not.
            None if kind == av::media::Type::Audio && picture.is_some() => (),
            None => return Err(av::Error::StreamNotFound),
        }
    }
    let mut target = av::format::output(out)?;
    let mut bases = vec![];
    for (input, index) in &inputs {
        let mut stream = target.add_stream(av::encoder::find(av::codec::Id::None))?;
        let source = input.stream(*index).ok_or(av::Error::StreamNotFound)?;
        stream.set_parameters(source.parameters());
        stream.set_time_base(source.time_base());
        bases.push(source.time_base());
        // The number of the codec in the old container can be wrong in the new one.
        unsafe { (*stream.parameters().as_mut_ptr()).codec_tag = 0; }
    }
    let mut options = av::Dictionary::new();
    if out.extension().is_some_and(|ext| ext == "mp4") {
        options.set("movflags", "+faststart");
        options.set("avoid_negative_ts", "disabled");
    }
    target.write_header_with(options)?;
    // Write both streams side by side, in the order of their time.
    let seconds = |packet: &av::Packet, n: usize| packet.dts().or(packet.pts()).unwrap_or(0) as f64 * f64::from(bases[n]);
    let mut waiting: Vec<Option<av::Packet>> = bases.iter().map(|_| None).collect();
    let mut done = vec![false; bases.len()];
    let mut last = vec![None; bases.len()];
    loop {
        for (n, (input, index)) in inputs.iter_mut().enumerate() {
            while waiting[n].is_none() && !done[n] {
                let mut packet = av::Packet::empty();
                match packet.read(input) {
                    Ok(()) if packet.stream() != *index => (),
                    Ok(()) if end.is_some_and(|end| seconds(&packet, n) >= end / 1000.) => done[n] = true,
                    Ok(()) => waiting[n] = Some(packet),
                    Err(av::Error::Eof) => done[n] = true,
                    Err(e) => return Err(e),
                }
            }
        }
        let Some(n) = (0..bases.len()).filter(|&n| waiting[n].is_some())
            .min_by(|&a, &b| seconds(waiting[a].as_ref().unwrap(), a).total_cmp(&seconds(waiting[b].as_ref().unwrap(), b))) else { break };
        let mut packet = waiting[n].take().unwrap();
        let shift = (start / 1000. / f64::from(bases[n])).round() as i64;
        packet.set_pts(packet.pts().map(|t| t - shift));
        packet.set_dts(packet.dts().map(|t| t - shift));
        packet.set_stream(n);
        packet.set_position(-1);
        packet.rescale_ts(bases[n], target.stream(n).ok_or(av::Error::StreamNotFound)?.time_base());
        // Two frames of a recording can fall on one tick of the new file. Each packet needs its own.
        if let (Some(dts), Some(before)) = (packet.dts(), last[n]) && dts <= before {
            packet.set_dts(Some(before + 1));
            packet.set_pts(packet.pts().map(|pts| pts.max(before + 1)));
        }
        last[n] = packet.dts().or(last[n]);
        packet.write_interleaved(&mut target)?;
    }
    target.write_trailer()?;
    if last.iter().any(Option::is_some) { Ok(()) } else { Err(av::Error::InvalidData) }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn page(presses: &[f64], media: usize) -> Page {
        let one = Media { id: "abcdefgh".into(), youtube: true, sound: false, place: [0.; 4], start: 0., end: 0., mute: false, volume: 100., stays: false, looping: false, at: None };
        Page { id: format!("p{}", presses.len()), presses: presses.to_vec(), media: vec![one; media] }
    }

    #[test]
    fn windows_share_the_work_and_begin_on_a_page_that_looks_the_same_from_both_sides() {
        let quiet = page(&[0.], 0);
        // All the motion stands on two pages. Each window gets one of them.
        let deck = [&quiet, &page(&[0., 1000., 1000.], 0), &quiet, &page(&[0., 1000., 1000.], 0), &quiet].map(Clone::clone);
        assert_eq!(cuts(&deck, 2), [(1, String::new()), (4, "slide=id.p3".into())]);
        assert_eq!(cuts(&deck, 1).len(), 1);
        // These pages move when they arrive, so no window can begin on them.
        assert_eq!(cuts(&vec![page(&[500.], 0); 9], 4).len(), 1);
        assert!(cuts(&vec![quiet; 12], 4).iter().all(|c| c.0 < 12));
    }

    #[test]
    fn a_cut_video_begins_and_ends_where_the_author_cut_it() {
        let dir = std::env::temp_dir().join(format!("mp-google-{}", api::new_token()));
        fs::create_dir(&dir).unwrap();
        // Two seconds, 25 pictures a second.
        let mut jpeg = vec![];
        image::codecs::jpeg::JpegEncoder::new(&mut jpeg).encode_image(&image::RgbImage::new(64, 36)).unwrap();
        let frames: Vec<_> = (0..50).map(|i| (i * 40, jpeg.clone())).collect();
        let (whole, cut) = (dir.join("whole.mov"), dir.join("cut.mkv"));
        canva::movie(&whole, &frames, 2000, &vec![0; 2 * 192_000], FrameRate::Fps60).unwrap();
        join(Some(&whole), Some(&whole), 500., Some(1500.), &cut).unwrap();
        let mut file = av::format::input(&cut).unwrap();
        let count = file.packets().filter(|(s, _)| s.index() == 0).count();
        assert_eq!(file.streams().count(), 2);
        assert!((24..=26).contains(&count), "{count} pictures");
        // A sound alone, and a file without a sound where a sound should be.
        join(None, Some(&whole), 0., None, &dir.join("sound.mka")).unwrap();
        canva::movie(&dir.join("silent.mov"), &frames, 2000, &[], FrameRate::Fps60).unwrap();
        assert!(join(None, Some(&dir.join("silent.mov")), 0., None, &dir.join("none.mka")).is_err());
        assert!(join(Some(&dir.join("silent.mov")), Some(&dir.join("silent.mov")), 0., None, &dir.join("silent.mp4")).is_ok());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    #[ignore = "Requires a file from Google Drive"]
    fn media_smoke() {
        let file = PathBuf::from(std::env::var_os("MP_TEST_MEDIA").unwrap());
        for ext in &FILES[..2] { println!("{ext}: {:?}", join(Some(&file), Some(&file), 0., None, &file.with_extension(ext))); }
    }
}
