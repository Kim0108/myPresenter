//! Converts a Bible file, as the app reads it, into data/bibles/<abbreviation>.json.
//! Usage: bible_import <in> <abbreviation> <language: id|en|zh> <out.json> [name]
//! With `--look <files>` it only says in JSON what each file holds, for tools/bibles/catalog.mjs.

/// One line for each file: its names, and how much of it is there and clean.
fn look(path: &str) -> serde_json::Value {
    let bible = match engine::import::bibles::read(std::path::Path::new(path)) {
        Ok(b) => b,
        Err(e) => return serde_json::json!({ "file": path, "error": e }),
    };
    let verses = || bible.books.iter().flat_map(|b| &b.chapters).flatten();
    // Marks of the file format that stayed in the text
    let odd: Vec<&String> = verses().filter(|v| v.contains(['\\', '\u{fffd}']) || ["</", "|strong", "|lemma", "=\""].iter().any(|m| v.contains(m))).take(3).collect();
    let psalm = |n: usize| bible.books.iter().find(|b| b.number == 19).and_then(|b| b.chapters.get(n - 1)).map_or(0, Vec::len);
    serde_json::json!({
        "file": path, "name": bible.name, "abbreviation": bible.abbreviation, "language": bible.language, "copyright": bible.copyright,
        "books": bible.books.iter().map(|b| b.number).collect::<Vec<_>>(), "odd": odd,
        "verses": verses().filter(|v| !v.is_empty()).count(), "empty": verses().filter(|v| v.is_empty()).count(),
        // The longest psalm is 119, or 118 in Bibles that count as the Greek one does
        "greek": psalm(118) > 170,
    })
}

fn main() {
    let a: Vec<String> = std::env::args().skip(1).collect();
    if a.first().is_some_and(|x| x == "--look") {
        let files = &a[1..];
        let at = std::sync::atomic::AtomicUsize::new(0);
        std::thread::scope(|s| for _ in 0..8.min(files.len()) {
            s.spawn(|| while let Some(f) = files.get(at.fetch_add(1, std::sync::atomic::Ordering::Relaxed)) { println!("{}", look(f)); });
        });
        return;
    }
    if a.len() < 4 {
        eprintln!("usage: bible_import <in> <abbreviation> <language: id|en|zh> <out.json> [name]");
        std::process::exit(2);
    }
    let mut bible = engine::import::bibles::read(std::path::Path::new(&a[0])).unwrap_or_else(|e| panic!("{}: {e}", a[0]));
    (bible.abbreviation, bible.language) = (a[1].clone(), a[2].clone());
    if let Some(name) = a.get(4) { bible.name = name.clone(); }
    let verses = bible.books.iter().flat_map(|b| &b.chapters).flatten().filter(|v| !v.is_empty()).count();
    std::fs::write(&a[3], serde_json::to_vec(&bible).expect("serialize")).unwrap_or_else(|e| panic!("{}: {e}", a[3]));
    println!("{} {}: {} books, {verses} verses -> {}", bible.abbreviation, bible.name, bible.books.len(), a[3]);
}
