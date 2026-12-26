//! Free Bibles from eBible.org, one at a time when the operator asks for it. The list of them is in
//! `ui/assets/bibles/catalog.json` (`tools/bibles/catalog.mjs` makes it and tries every entry with our reader).

use std::io::Read;
use std::time::Duration;

/// The largest is 9 MB.
const MOST_BYTES: u64 = 64 << 20;

/// The zip with the USFM files of a translation. The api checked the id.
pub fn get(id: &str) -> Result<Vec<u8>, String> {
    // The checks answer from this computer
    let site = std::env::var("MYPRESENTER_BIBLE_SITE").unwrap_or_else(|_| "https://ebible.org/Scriptures".into());
    crate::help::claude::tls();
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .timeout_connect(Some(Duration::from_secs(15)))
        .timeout_global(Some(Duration::from_secs(280)))
        .build()
        .into();
    let mut answer = agent.get(format!("{site}/{id}_usfm.zip")).call().map_err(|e| e.to_string())?;
    let mut zip = Vec::new();
    answer.body_mut().as_reader().take(MOST_BYTES + 1).read_to_end(&mut zip).map_err(|e| e.to_string())?;
    if zip.len() as u64 > MOST_BYTES || !zip.starts_with(b"PK") { return Err("the answer is not the zip of a Bible".into()); }
    Ok(zip)
}
