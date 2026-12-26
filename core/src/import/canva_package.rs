//! myPlan prepares the public view once. Only slide metadata and bounded
//! media bytes cross machines. Paths, slide IDs and playback are built here.
use super::*;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{fs, io::{self, BufRead, Read, Write}};
use url::Url;

const INVALID: &str = "Canva: transfer";
const LIMIT: u64 = 3 * 1024 * 1024 * 1024;

#[derive(Deserialize, Serialize)]
struct Manifest {
    id: String,
    url: String,
    version: Option<u64>,
    #[serde(default)]
    frame_rate: Option<String>,
    name: String,
    review: Vec<u32>,
    #[serde(default)]
    google_slides: bool,
    // Viewer label, JPEG bytes, small preview bytes, optional MOV bytes.
    slides: Vec<(String, u64, u64, u64)>,
    /// Videos and sounds that play from their own file, after the files of the slides.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    media: Vec<Media>,
}

#[derive(Deserialize, Serialize)]
struct Media {
    file: String,
    bytes: u64,
    #[serde(flatten)]
    play: canva::Play,
    /// The slides that show it, from 1.
    slides: Vec<usize>,
}

/// `3-1.mp4`: the first video of page 3. `loop-3-2.mov`: the animated pictures after its second click.
/// Nothing else may name a file in a package.
fn media_name(name: &str) -> bool {
    let number = |s: &str| (1..=3).contains(&s.len()) && s.bytes().all(|b| b.is_ascii_digit());
    let round = name.strip_prefix("loop-");
    round.unwrap_or(name).split_once('.').is_some_and(|(stem, ext)| if round.is_some() { ext == "mov" } else { google::FILES.contains(&ext) }
        && stem.split_once('-').is_some_and(|(page, i)| number(page) && number(i)))
}

pub(super) use api::rundown::prepared_canva as prepared;

/// Run inside a private, empty job directory. The gateway publishes only
/// after the worker exits successfully and the package has a digest.
pub fn prepare_package(link: &str, id: &str, root: &Path, rate: FrameRate, report: fn(u32, u32)) -> Result<serde_json::Value, &'static str> {
    if !prepared(id) { return Err(INVALID); }
    let url = canva::resolve(link)?;
    let capture = canva::capture(&url, id, root, None, rate, &canva::Progress::reporting(report))?;
    let doc = &capture.doc;
    let info = deck_result(doc, 0, vec![]);
    let mut manifest = Manifest {
        id: id.into(), url: url.to_string(), version: canva_sync::saved_version(root, id),
        frame_rate: Some(rate.to_string()),
        name: doc.name.clone(), review: doc.deck.as_ref().unwrap().review_pages.clone(), google_slides: doc.deck.as_ref().unwrap().google_slides, slides: vec![], media: vec![],
    };
    let mut files = vec![];
    for (index, slide) in doc.groups[0].slides.iter().enumerate() {
        let mut size = |ext: &str| -> Result<u64, &'static str> {
            let path = root.join(format!("{:03}.{ext}", index+1));
            let bytes = path.metadata().map_err(|_| INVALID)?.len();
            if bytes == 0 { return Err(INVALID); }
            files.push(path);
            Ok(bytes)
        };
        manifest.slides.push((slide.label.clone(), size("jpg")?, size("thumb.jpg")?,
            if canva::clip(slide) { size("mov")? } else { 0 }));
    }
    for (slide, number) in doc.groups[0].slides.iter().zip(1..) {
        let videos = slide.elements[canva::media_from(slide)..].iter().filter_map(|e| match e {
            Element::Video { path, rect, looping, .. } => Some((path, canva::Play { place: Some(*rect), volume: 100, looping: *looping })),
            _ => None,
        });
        let sounds = slide.pptx_audio.iter().zip(&slide.pptx_audio_play)
            .map(|(path, play)| (path, canva::Play { place: None, volume: play.volume_percent, looping: play.looping }));
        for (path, play) in videos.chain(sounds) {
            let file = Path::new(path).file_name().and_then(|n| n.to_str()).filter(|n| media_name(n)).ok_or(INVALID)?;
            if let Some(known) = manifest.media.iter_mut().find(|m| m.file == file) { known.slides.push(number); continue; }
            let bytes = Path::new(path).metadata().map_err(|_| INVALID)?.len();
            manifest.media.push(Media { file: file.into(), bytes, play, slides: vec![number] });
            files.push(path.into());
        }
    }
    let write = || -> io::Result<()> {
        let mut file = fs::File::create_new(root.join("ready"))?;
        serde_json::to_writer(&mut file, &manifest)?;
        file.write_all(b"\n")?;
        for path in files {
            io::copy(&mut fs::File::open(path)?, &mut file)?;
        }
        file.sync_all()
    };
    write().map_err(|_| INVALID)?;
    Ok(serde_json::json!({
        "name": doc.name, "source": format!("{:x}", Sha256::digest(url.as_str())),
        "version": manifest.version, "pages": info.canva_pages, "clips": info.canva_clips, "review": manifest.review,
    }))
}

enum Target<'a> {
    Plan(&'a str),
    Link(&'a Url, u64, FrameRate),
}

impl Target<'_> {
    fn key(&self) -> String {
        match self {
            Self::Plan(id) => id.to_string(),
            Self::Link(url, version, _) => format!("{:x}-{version}", Sha256::digest(url.as_str())),
        }
    }
}

// Bound every file, and never use a path or a command supplied by a package.
fn receive(mut input: impl Read, size: u64, digest: &str, expected: &Target<'_>, dir: &Path,
           progress: &canva::Progress, permitted: impl Fn() -> bool) -> io::Result<Imported> {
    let bad = || io::Error::new(io::ErrorKind::InvalidData, INVALID);
    if !(1..=LIMIT).contains(&size) || digest.len() != 64 { return Err(bad()); }
    let mut header = vec![];
    // Only the prefix is buffered. Keep the body in the same reader.
    let mut stream = io::BufReader::new(&mut input);
    stream.by_ref().take(128 * 1024).read_until(b'\n', &mut header)?;
    if !header.ends_with(b"\n") { return Err(bad()); }
    let data: Manifest = serde_json::from_slice(&header)?;
    let url = canva::parse(&data.url).map_err(|_| bad())?;
    if canva::Site::of(&url).is_none() || !prepared(&data.id) || data.name.is_empty()
        || data.name.chars().count() > 160 || !(1..=canva::MAX_STEPS).contains(&data.slides.len())
        || data.review.iter().any(|&i| i == 0 || i as usize > data.slides.len())
        || data.media.iter().any(|m| !media_name(&m.file) || m.bytes == 0 || m.play.place.is_some_and(|p| p.iter().any(|n| !n.is_finite()))
            || m.slides.is_empty() || m.slides.iter().any(|&i| i == 0 || i > data.slides.len())) { return Err(bad()); }
    // Older workers requested all frames with no booth-specific ceiling.
    let recorded = data.frame_rate.as_deref().unwrap_or("60").parse::<FrameRate>().map_err(|_| bad())?;
    let id = match expected {
        Target::Plan(id) if *id == data.id => data.id,
        Target::Link(link, version, rate) if **link == url && data.version == Some(*version)
            && (recorded.fps().round() >= rate.fps().round() || data.slides.iter().all(|s| s.3 == 0)) =>
            format!("canva-{:016x}", unique("canva", 0)),
        _ => return Err(bad()),
    };
    let mut bytes = header.len() as u64;
    let mut hash = Sha256::new();
    hash.update(&header);
    // Use a new folder on every retry. No partial download changes a live file.
    let out = match expected {
        Target::Plan(_) => dir.join(format!("{id}-{:016x}", unique("canva", 0))),
        Target::Link(..) => dir.join(&id),
    };
    fs::create_dir_all(dir)?;
    fs::create_dir(&out)?;
    let download = || -> io::Result<Imported> {
        let mut slides = vec![];
        let mut buffer = vec![0_u8; 128 * 1024];
        let (mut page, mut step) = (0, 0);
        let total = data.slides.last().and_then(|s| s.0.split('.').next()?.parse::<u64>().ok()).ok_or_else(bad)?;
        if !(1..=150).contains(&total) { return Err(bad()); }
        let mut percent = 0;
        let mut save = |path: &Path, length: u64| -> io::Result<()> {
            if length > size.saturating_sub(bytes) { return Err(bad()); }
            let mut file = fs::File::create_new(path)?;
            let mut left = length;
            while left > 0 {
                let n = buffer.len().min(left as usize);
                stream.read_exact(&mut buffer[..n])?;
                hash.update(&buffer[..n]);
                file.write_all(&buffer[..n])?;
                bytes += n as u64;
                left -= n as u64;
                let done = ((bytes*100/size) as u32).min(99);
                if done != percent {
                    if !permitted() { return Err(bad()); }
                    percent = done;
                    if matches!(expected, Target::Plan(_)) { progress.transfer(done); }
                }
            }
            Ok(())
        };
        for (index, (label, still, thumb, mov)) in data.slides.into_iter().enumerate() {
            if label == (page+1).to_string() {
                page += 1;
                step = 0;
            } else if page > 0 && step < canva::MAX_BUILDS && label == format!("{page}.{}", step+1) {
                step += 1;
            } else { return Err(bad()); }
            if still == 0 || thumb == 0 || still > 32 << 20 || thumb > 2 << 20 { return Err(bad()); }
            let path = out.join(format!("{:03}.jpg", index+1));
            for (ext, length) in [("jpg", still), ("thumb.jpg", thumb), ("mov", mov)] {
                if length == 0 { continue; }
                save(&path.with_extension(ext), length)?;
            }
            if image::image_dimensions(&path).ok() != Some((WIDTH, 1080)) { return Err(bad()); }
            slides.push(canva::public_slide(&id, index+1, label, &path, mov > 0));
            if matches!(expected, Target::Link(..)) { progress.saved(page, total, slides.len()); }
        }
        if !data.media.is_empty() { fs::create_dir(out.join("media"))?; }
        for media in data.media {
            let path = out.join("media").join(&media.file);
            save(&path, media.bytes)?;
            for i in media.slides { canva::add_media(&mut slides[i - 1], media.play, path.to_string_lossy().into_owned()); }
        }
        if bytes != size || format!("{:x}", hash.finalize()) != digest || !permitted() { return Err(bad()); }
        canva_sync::save_source(&out, &url, &id, data.version, recorded)?;
        Ok(canva::public_deck(&id, data.name, slides, data.review, data.google_slides))
    };
    let result = download();
    if result.is_err() { let _ = fs::remove_dir_all(&out); }
    result
}

fn download(access: &crate::remote::Access, dir: &Path, target: Target<'_>, progress: &canva::Progress) -> Option<Imported> {
    let key = target.key();
    let (mut endpoint, token) = access.canva_endpoint()?;
    endpoint.path_segments_mut().ok()?.push(&key);
    let reply = super::import_agent().get(endpoint.as_str()).config()
        .timeout_connect(Some(std::time::Duration::from_secs(4)))
        .timeout_global(Some(std::time::Duration::from_secs(300))).build()
        .header("Authorization", &format!("Bearer {token}")).call().ok()?;
    if reply.status().as_u16() != 200 { return None; }
    let size = reply.headers().get("Content-Length")?.to_str().ok()?.parse().ok()?;
    let digest = reply.headers().get("X-Canva-SHA256")?.to_str().ok()?.to_owned();
    receive(reply.into_body().into_reader(), size, &digest, &target, dir, progress, || {
        access.canva_endpoint().is_some_and(|(_, current)| current == token)
    }).ok()
}

pub(super) fn cached(access: &crate::remote::Access, dir: &Path, link: &mut canva_sync::PublicLink, rate: FrameRate, progress: &canva::Progress) -> Option<Imported> {
    // Never use a server copy unless Canva confirms the exact public revision.
    access.canva_endpoint()?;
    let version = link.version()?;
    download(access, dir, Target::Link(&link.url, version, rate), progress)
}

pub(super) fn fetch(queue: &Sender<(api::Command, api::Reply)>, dir: &Path, id: &str,
                    access: &crate::remote::Access, progress: &canva::Progress) -> Result<pb::DeckImported, String> {
    let imported = download(access, dir, Target::Plan(id), progress).ok_or(INVALID)?;
    let out = folder(dir, &imported.doc).ok_or(INVALID)?.to_owned();
    let result = save_deck(queue, imported, 0)?;
    canva_sync::register_link(access, &out, id);
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn transfer_binds_the_revision_and_never_exposes_a_partial_deck() {
        let id = "canva-p0123456789abcdef0123456789abcdef";
        let url = canva::parse("https://www.canva.com/design/abc_1/x-A/view").unwrap();
        let dir = std::env::temp_dir().join(format!("mp-canva-{}", api::new_token()));
        fs::create_dir(&dir).unwrap();
        let mut jpeg = Vec::new();
        image::codecs::jpeg::JpegEncoder::new(&mut jpeg)
            .encode_image(&image::RgbImage::new(WIDTH, 1080)).unwrap();
        let manifest = Manifest {
            id: id.into(), url: url.to_string(), version: Some(7), frame_rate: Some("30".into()), name: "Service".into(),
            review: vec![], google_slides: true, slides: vec![("1".into(), jpeg.len() as u64, jpeg.len() as u64, 4)],
            media: vec![Media { file: "1-1.mp4".into(), bytes: 5, play: canva::Play { place: Some([10., 20., 300., 200.]), volume: 100, looping: false }, slides: vec![1] },
                Media { file: "1-2.mka".into(), bytes: 5, play: canva::Play { place: None, volume: 30, looping: true }, slides: vec![1] }],
        };
        let mut bytes = serde_json::to_vec(&manifest).unwrap();
        bytes.push(b'\n');
        bytes.extend(&jpeg);
        bytes.extend(&jpeg);
        bytes.extend(b"clip");
        bytes.extend(b"videosound");
        let digest = format!("{:x}", Sha256::digest(&bytes));
        let get = |input: &[u8], target: Target<'_>, allowed| {
            receive(input, bytes.len() as u64, &digest, &target, &dir, &canva::Progress::default(), || allowed)
        };
        let mut corrupted = bytes.clone();
        *corrupted.last_mut().unwrap() ^= 1;
        assert!(!prepared(&format!("{id}/..")));
        assert!(media_name("12-3.mp4") && media_name("loop-3-2.mov") && !["../1-1.mp4", "1-1.jpg", "1-1.mp4/x", "1.mp4", "a-1.mp4", "loop-1-1.mp4", "1-1.mov"].iter().any(|n| media_name(n)));
        assert!(get(&bytes, Target::Plan("other"), true).is_err());
        assert!(get(&bytes, Target::Link(&url, 8, FrameRate::Fps30), true).is_err());
        assert!(get(&bytes, Target::Link(&url, 7, FrameRate::Fps60), true).is_err());
        assert!(get(&bytes, Target::Plan(id), false).is_err());
        assert!(get(&bytes[..bytes.len()-1], Target::Plan(id), true).is_err());
        assert!(get(&corrupted, Target::Plan(id), true).is_err());
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 0);
        for target in [Target::Plan(id), Target::Link(&url, 7, FrameRate::Fps30)] {
            let from_plan = matches!(target, Target::Plan(_));
            let doc = get(&bytes, target, true).unwrap().doc;
            assert_eq!(doc.id == id, from_plan);
            let saved = folder(&dir, &doc).unwrap();
            assert_eq!(canva_sync::saved_version(saved, &doc.id), Some(7));
            let Element::Video { path, .. } = &doc.groups[0].slides[0].elements[1] else { panic!("missing clip") };
            assert_eq!(Path::new(path), saved.join("001.mov"));
            assert_eq!(fs::read(path).unwrap(), b"clip");
            // The video and the sound play from their own files.
            let slide = &doc.groups[0].slides[0];
            assert!(matches!(&slide.elements[2..], [Element::Video { path, rect: [10., 20., 300., 200.], .. }] if fs::read(path).unwrap() == b"video"));
            assert!(canva::clip(slide) && slide.pptx_audio.iter().all(|path| fs::read(path).unwrap() == b"sound") && slide.pptx_audio.len() == 1);
            assert_eq!(slide.pptx_audio_play, [engine::model::AudioPlay { volume_percent: 30, looping: true }]);
            assert!(doc.deck.as_ref().unwrap().google_slides);
            assert_eq!(canva::clips(&doc), 3);
        }
        fs::remove_dir_all(dir).unwrap();
    }
}
