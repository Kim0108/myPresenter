//! A Bible translation from a file, a folder or a zip: USFM and USX (also in the packages of eBible.org, the Digital
//! Bible Library and ProPresenter), OSIS, Zefania XML, OpenSong XML, databases (OpenLP, MyBible, MySword, e-Sword),
//! tables (Excel, CSV, plain lines) and JSON (FreeShow, our own and others). Notes, headings and cross references stay
//! out. The church answers for its licence.

mod tables;

use super::{markup, songs::text};
use crate::bible::{Bible, Book, book_name, find_book, language_of};
use crate::book_names::NAMES;
use roxmltree::Node;
use std::io::Read;
use std::path::Path;

/// For one file, and for all that is read from a folder or a zip.
const MOST_BYTES: u64 = 96 << 20;
const MOST_IN_ALL: u64 = 512 << 20;
/// Files in a folder or a zip that can hold a Bible or say something about it.
const KNOWN: [&str; 21] = [
    "usfm", "sfm", "ptx", "usx", "xml", "osis", "json", "fsb", "csv", "tsv", "txt", "xlsx", "sqlite3", "sqlite", "db", "bblx", "bbli", "mybible",
    "ewb", "htm", "html",
];
/// Book codes in the order of [`crate::bible::BOOKS`]: OSIS, and USFM where it differs in more than the case.
const OSIS: [&str; 66] = [
    "gen", "exod", "lev", "num", "deut", "josh", "judg", "ruth", "1sam", "2sam", "1kgs", "2kgs", "1chr", "2chr", "ezra", "neh", "esth", "job",
    "ps", "prov", "eccl", "song", "isa", "jer", "lam", "ezek", "dan", "hos", "joel", "amos", "obad", "jonah", "mic", "nah", "hab", "zeph", "hag",
    "zech", "mal", "matt", "mark", "luke", "john", "acts", "rom", "1cor", "2cor", "gal", "eph", "phil", "col", "1thess", "2thess", "1tim", "2tim",
    "titus", "phlm", "heb", "jas", "1pet", "2pet", "1john", "2john", "3john", "jude", "rev",
];
const USFM: [&str; 66] = [
    "gen", "exo", "lev", "num", "deu", "jos", "jdg", "rut", "1sa", "2sa", "1ki", "2ki", "1ch", "2ch", "ezr", "neh", "est", "job", "psa", "pro",
    "ecc", "sng", "isa", "jer", "lam", "ezk", "dan", "hos", "jol", "amo", "oba", "jon", "mic", "nam", "hab", "zep", "hag", "zec", "mal", "mat",
    "mrk", "luk", "jhn", "act", "rom", "1co", "2co", "gal", "eph", "php", "col", "1th", "2th", "1ti", "2ti", "tit", "phm", "heb", "jas", "1pe",
    "2pe", "1jn", "2jn", "3jn", "jud", "rev",
];

/// Puts verses in their place. The deuterocanonical books have no place in the app and are left out.
#[derive(Default)]
struct Text {
    books: Vec<Book>,
    /// Verses that stand together in the file, as "1-2": book, chapter, first and last
    together: Vec<(u8, usize, usize, usize)>,
    /// The chapters that earlier files gave. A package can hold a book twice, and the first one counts.
    closed: Vec<(u8, usize)>,
}

impl Text {
    fn add(&mut self, book: u8, name: Option<&str>, chapter: usize, verse: usize, words: &str) {
        // The longest psalm has 176 verses; a number far above that is a mistake in the file
        if !(1..=66).contains(&book) || !(1..=150).contains(&chapter) || !(1..=200).contains(&verse) { return; }
        if self.closed.contains(&(book, chapter)) { return; }
        let i = self.books.iter().position(|b| b.number == book).unwrap_or_else(|| {
            self.books.push(Book { number: book, name: name.unwrap_or_default().trim().to_owned(), chapters: Vec::new() });
            self.books.len() - 1
        });
        let chapters = &mut self.books[i].chapters;
        if chapters.len() < chapter { chapters.resize(chapter, Vec::new()); }
        let verses = &mut chapters[chapter - 1];
        if verses.len() < verse { verses.resize(verse, String::new()); }
        verses[verse - 1].push_str(&markup::plain(words));
    }

    /// The verses `first` to `last` share the text of the first one.
    fn join(&mut self, book: u8, chapter: usize, (first, last): (usize, usize)) {
        if chapter > 0 && first > 0 && last <= 200 && last > first && last - first < 60 && !self.closed.contains(&(book, chapter)) {
            self.together.push((book, chapter, first, last));
        }
    }

    fn end_of_file(&mut self) {
        self.closed = self.books.iter().flat_map(|b| (1..=b.chapters.len()).filter(|c| !b.chapters[c - 1].is_empty()).map(|c| (b.number, c))).collect();
    }

    /// A reference to any of the joined verses opens them: "(3:1)" in place of a verse means that chapter 3, verse 1 has its words.
    fn books(mut self) -> Vec<Book> {
        for (book, chapter, first, last) in self.together {
            let Some(verses) = self.books.iter_mut().find(|b| b.number == book).and_then(|b| b.chapters.get_mut(chapter - 1)) else { continue };
            if verses.get(first - 1).is_none_or(|v| v.trim().is_empty()) { continue; }
            if verses.len() < last { verses.resize(last, String::new()); }
            for v in &mut verses[first..last] { if v.trim().is_empty() { *v = format!("({chapter}:{first})"); } }
        }
        self.books.retain(|b| b.chapters.iter().flatten().any(|v| !v.trim().is_empty()));
        self.books
    }
}

/// "3" is 3 to 3, "1-2" is 1 to 2, "4b" is 4.
fn numbers(words: &str) -> (usize, usize) {
    let mut all = words.split(|c: char| !c.is_ascii_digit()).filter(|n| !n.is_empty()).filter_map(|n| n.parse().ok());
    let first = all.next().unwrap_or(0);
    (first, all.next_back().unwrap_or(first).max(first))
}

struct File { name: String, bytes: Vec<u8> }

impl File {
    fn is(&self, name: &str) -> bool { self.name.rsplit(['/', '\\']).next().is_some_and(|n| n.eq_ignore_ascii_case(name)) }
}

fn extension(name: &str) -> String {
    name.rsplit(['/', '\\']).next().and_then(|n| n.rsplit_once('.')).map(|(_, e)| e.to_lowercase()).unwrap_or_default()
}

/// What stands in `path`: the file itself, the files of a folder, or those of a zip.
fn files(path: &Path) -> Result<Vec<File>, String> {
    let error = |e: std::io::Error| e.to_string();
    let too_large = || "it is too large for a Bible".to_owned();
    let wanted = |name: &str| KNOWN.contains(&extension(name).as_str()) && !name.contains("__MACOSX") && !name.rsplit('/').next().is_some_and(|n| n.starts_with('.'));
    let mut out: Vec<File> = Vec::new();
    let mut left = MOST_IN_ALL;
    if path.is_dir() {
        let mut folders = vec![(path.to_owned(), 0)];
        while let Some((folder, depth)) = folders.pop() {
            for entry in std::fs::read_dir(&folder).map_err(error)?.flatten() {
                let (p, kind) = (entry.path(), entry.file_type().map_err(error)?);
                if kind.is_dir() && depth < 4 { folders.push((p, depth + 1)); continue; }
                let name = p.strip_prefix(path).unwrap_or(&p).to_string_lossy().replace('\\', "/");
                let size = entry.metadata().map_or(0, |m| m.len());
                if !kind.is_file() || !wanted(&name) || size > MOST_BYTES { continue; }
                left = left.checked_sub(size).ok_or_else(too_large)?;
                out.push(File { name, bytes: std::fs::read(&p).map_err(error)? });
            }
        }
    } else {
        let name = path.file_name().unwrap_or_default().to_string_lossy().into_owned();
        let file = std::fs::File::open(path).map_err(error)?;
        let mut start = [0; 4];
        let zipped = (&file).read(&mut start).map_err(error)? == 4 && start == *b"PK\x03\x04" && extension(&name) != "xlsx";
        if !zipped {
            if file.metadata().map_err(error)?.len() > MOST_BYTES { return Err(too_large()); }
            return Ok(vec![File { name, bytes: std::fs::read(path).map_err(error)? }]);
        }
        let mut zip = zip::ZipArchive::new(std::io::BufReader::new(file)).map_err(|e| e.to_string())?;
        for i in 0..zip.len() {
            // An entry that we cannot unpack is no reason to lose the others
            let Ok(entry) = zip.by_index(i) else { continue };
            let Ok(name) = entry.name().map(|n| n.replace('\\', "/")) else { continue };
            if !entry.is_file() || !wanted(&name) { continue; }
            let mut bytes = Vec::new();
            // The size in the zip is only what the zip says: count what comes out
            if entry.take(MOST_BYTES + 1).read_to_end(&mut bytes).is_err() || bytes.len() as u64 > MOST_BYTES { continue; }
            left = left.checked_sub(bytes.len() as u64).ok_or_else(too_large)?;
            out.push(File { name, bytes });
        }
    }
    out.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(out)
}

/// The Bible in `path`, with the best guess for its name, short name and language. The operator can change these.
pub fn read(path: &Path) -> Result<Bible, String> {
    let stem = path.file_stem().unwrap_or_default().to_string_lossy().into_owned();
    let files = files(path)?;
    let mut bible = empty();
    let mut all = Text::default();
    let start = |f: &File| f.bytes.iter().copied().filter(|b| b.is_ascii() && !b.is_ascii_whitespace() && *b != 0).take(3).collect::<Vec<u8>>();
    let (marked, rest): (Vec<&File>, Vec<&File>) = files.iter().partition(|f| start(f) == *b"\\id");
    let (usx_files, mut rest): (Vec<&File>, Vec<&File>) = rest.into_iter().partition(|f| extension(&f.name) == "usx");
    if !marked.is_empty() {
        let mut titles = Vec::new();
        for file in marked { titles.push(usfm(&text(&file.bytes), &mut all)); all.end_of_file(); }
        // "\\id GEN - Berean Study Bible" in every file: that is the name
        if titles.len() > 1 && titles.iter().all(|t| *t == titles[0]) { bible.name.clone_from(&titles[0]); }
        about(&files, &mut bible);
    } else if !usx_files.is_empty() {
        for file in usx_files { usx(&text(&file.bytes), &mut all); all.end_of_file(); }
        about(&files, &mut bible);
    } else {
        // One file holds the Bible. Beside it can be a page about it, or the notes in another file.
        rest.sort_by_key(|f| std::cmp::Reverse(f.bytes.len()));
        let mut why = "it is not a Bible file that we can read".to_owned();
        for file in rest {
            let mut found = (empty(), Text::default());
            let read = match extension(&file.name).as_str() {
                "htm" | "html" => continue,
                "xlsx" => tables::excel(&file.bytes, &mut found.1),
                _ if file.bytes.starts_with(b"SQLite format 3\0") => tables::database(&file.bytes, &mut found.0, &mut found.1),
                _ if matches!(start(file).first(), Some(b'{' | b'[')) => {
                    if let Some(b) = serde_json::from_slice::<Bible>(&file.bytes).or_else(|_| Bible::from_faithflow(&file.bytes, &short(&stem), "")).ok()
                        .filter(|b| !b.books.is_empty()) { return Ok(finish(b, &stem)); }
                    tables::json(&file.bytes, &mut found.0, &mut found.1)
                }
                _ if start(file).first() == Some(&b'<') => xml(&text(&file.bytes), &mut found.0, &mut found.1),
                _ => { tables::lines(&text(&file.bytes), &mut found.1); Ok(()) }
            };
            match read {
                Ok(()) if !found.1.books.is_empty() => { (bible, all) = found; break; }
                Ok(()) => {}
                Err(e) => why = e,
            }
        }
        if all.books.is_empty() { return Err(why); }
    }
    bible.books = all.books();
    if bible.books.is_empty() { return Err("there are no Bible verses in it".into()); }
    Ok(finish(bible, &stem))
}

/// What the pages beside USFM and USX files say: `copr.htm` of eBible.org, `metadata.xml` of the Digital Bible Library and
/// `rvmetadata.xml` of ProPresenter.
fn about(files: &[File], bible: &mut Bible) {
    let set = |field: &mut String, value: Option<String>| if let Some(v) = value.map(|v| v.split_whitespace().collect::<Vec<_>>().join(" ")).filter(|v| !v.is_empty()) { *field = v; };
    if let Some(page) = files.iter().find(|f| f.is("copr.htm")).map(|f| text(&f.bytes)) {
        let between = |from: &str, to: &str| page.split_once(from).and_then(|(_, rest)| rest.split_once(to)).map(|(words, _)| words);
        set(&mut bible.name, between("<title>", "</title>").map(tables::without_tags));
        set(&mut bible.language, between("/language/", "'").map(|c| c.chars().take_while(char::is_ascii_alphabetic).collect()));
        set(&mut bible.copyright, between("</h2>", "Language:").map(tables::without_tags));
    }
    for name in ["metadata.xml", "rvmetadata.xml"] {
        let Some(words) = files.iter().find(|f| f.is(name)).map(|f| text(&f.bytes)) else { continue };
        let Ok(doc) = roxmltree::Document::parse(&words) else { continue };
        let at = |path: &[&str]| path.iter().try_fold(doc.root_element(), |n, name| n.children().find(|c| c.tag_name().name() == *name))
            .map(|n| n.descendants().filter(Node::is_text).filter_map(|t| t.text()).collect::<Vec<_>>().join(" "));
        set(&mut bible.name, at(&["identification", "nameLocal"]).filter(|n| !n.trim().is_empty()).or_else(|| at(&["identification", "name"])).or_else(|| at(&["name"])));
        set(&mut bible.abbreviation, at(&["identification", "abbreviationLocal"]).filter(|n| !n.trim().is_empty())
            .or_else(|| at(&["identification", "abbreviation"])).or_else(|| at(&["displayAbbreviation"])).or_else(|| at(&["abbreviation"])));
        set(&mut bible.language, at(&["language", "iso"]));
        set(&mut bible.copyright, at(&["copyright", "fullStatement", "statementContent"]).or_else(|| at(&["copyright", "statement"])).or_else(|| at(&["copyright"])));
    }
}

fn xml(words: &str, bible: &mut Bible, all: &mut Text) -> Result<(), String> {
    let other = || "it is not a Bible file that we can read".to_owned();
    let doc = roxmltree::Document::parse(words).map_err(|_| other())?;
    let root = doc.root_element();
    let info = |names: &[&str]| root.descendants().filter(|n| names.iter().any(|t| n.tag_name().name().eq_ignore_ascii_case(t)))
        .find_map(|n| n.text()).map(str::trim).filter(|t| !t.is_empty()).map(str::to_owned);
    match root.tag_name().name().to_lowercase().as_str() {
        "osis" => {
            osis(root, &mut None, all);
            bible.language = root.descendants().find_map(|n| n.attribute(("http://www.w3.org/XML/1998/namespace", "lang"))).unwrap_or_default().to_owned();
            let work = root.descendants().find(|n| n.tag_name().name() == "work");
            bible.name = work.and_then(|w| w.children().find(|n| n.tag_name().name() == "title")).and_then(|n| n.text()).unwrap_or_default().trim().to_owned();
            bible.abbreviation = root.descendants().find_map(|n| n.attribute("osisIDWork")).unwrap_or_default().to_owned();
            bible.copyright = info(&["rights"]).unwrap_or_default();
        }
        "xmlbible" | "x" => {
            zefania(root, all);
            bible.name = root.attribute("biblename").map(str::to_owned).or_else(|| info(&["title"])).unwrap_or_default();
            bible.abbreviation = info(&["identifier"]).unwrap_or_default();
            bible.language = info(&["language"]).unwrap_or_default();
            bible.copyright = info(&["rights"]).unwrap_or_default();
        }
        "bible" => opensong(root, all),
        "usx" => usx(words, all),
        _ => return Err(other()),
    }
    Ok(())
}

fn empty() -> Bible {
    Bible { abbreviation: String::new(), name: String::new(), language: String::new(), copyright: String::new(), books: Vec::new() }
}

/// "King James Version" -> "KJV", "kjv-osis" -> "KJVOSIS": a short name for the start.
fn short(name: &str) -> String {
    let words: Vec<&str> = name.split(|c: char| !c.is_alphanumeric()).filter(|w| !w.is_empty()).collect();
    let initials = words.len() > 2 && words.iter().all(|w| w.chars().count() > 1);
    let s: String = if initials { words.iter().filter_map(|w| w.chars().next()).collect() } else { words.concat() };
    s.to_uppercase().chars().take(8).collect()
}

fn finish(mut bible: Bible, file: &str) -> Bible {
    if bible.name.trim().is_empty() { bible.name = file.to_owned(); }
    if bible.language.trim().is_empty() {
        // The letters say it for some languages, the names of the books for others
        let some: String = bible.books.iter().flat_map(|b| &b.chapters).flatten().take(60).map(String::as_str).collect();
        let has = |from: char, to: char| some.chars().filter(|c| (from..=to).contains(c)).count() > 40;
        bible.language = if has('\u{3041}', '\u{30fe}') { "ja" } else if has('\u{ac00}', '\u{d7a3}') { "ko" } else if has('\u{4e00}', '\u{9fff}') { "zh" }
            else { language_of(bible.books.iter().map(|b| (b.number, b.name.as_str()))).unwrap_or_default() }.to_owned();
    }
    let code = bible.language.split(['-', '_']).next().unwrap_or_default().to_lowercase();
    // three-letter codes, as OSIS and Zefania files have them
    bible.language = match code.as_str() {
        "ind" | "may" | "ms" => "id",
        "eng" => "en",
        "zho" | "chi" | "cmn" => "zh",
        "spa" => "es",
        "por" => "pt",
        "fra" | "fre" => "fr",
        "deu" | "ger" => "de",
        "nld" | "dut" => "nl",
        "ita" => "it",
        "kor" => "ko",
        "jpn" => "ja",
        "vie" => "vi",
        "tl" | "tgl" => "fil",
        "rus" => "ru",
        "swa" | "swh" => "sw",
        c => c,
    }
    .to_owned();
    let language = bible.language.clone();
    let made = short(if bible.abbreviation.trim().is_empty() || bible.abbreviation.len() > 12 { &bible.name } else { &bible.abbreviation });
    bible.abbreviation = made;
    bible.books.sort_by_key(|b| b.number);
    for verse in bible.books.iter_mut().flat_map(|b| &mut b.chapters).flatten() {
        // Chinese Bibles put a wide space before the name of God: it stays
        *verse = verse.replace(['*', '¶'], "").split(|c: char| c.is_whitespace() && c != '\u{3000}').filter(|w| !w.is_empty()).collect::<Vec<_>>().join(" ")
            .trim().to_owned();
    }
    bible.speak(&language);
    bible
}

impl Bible {
    /// Sets the language, and what depends on it: the names of the books, and no spaces in Chinese and Japanese.
    pub fn speak(&mut self, language: &str) {
        self.language = language.to_owned();
        for book in &mut self.books {
            // a name of the file itself stays, one that we gave changes with the language
            let ours = |name: &str| name.is_empty() || ["id", "en"].iter().chain(NAMES.iter().map(|(l, _)| l)).any(|l| book_name(book.number, l) == name);
            if matches!(language, "id" | "en") || ours(&book.name) {
                let traditional = language == "zh" && book.chapters.iter().flatten().any(|v| v.contains(['說', '為', '來', '們', '華']));
                book.name = book_name(book.number, if traditional { "zh-Hant" } else { language }).to_owned();
            }
            if matches!(language, "zh" | "ja") { book.chapters.iter_mut().flatten().for_each(|v| *v = v.replace(' ', "")); }
        }
    }
}

fn code(list: &[&str; 66], code: &str) -> Option<u8> {
    list.iter().position(|c| code.eq_ignore_ascii_case(c)).map(|i| i as u8 + 1)
}

fn osis(node: Node, at: &mut Option<(u8, usize, usize)>, out: &mut Text) {
    let place = |id: &str| -> Option<(u8, usize, usize)> {
        let mut parts = id.split_whitespace().next()?.split('!').next()?.rsplitn(3, '.');
        let (verse, chapter, book) = (parts.next()?.parse().ok()?, parts.next()?.parse().ok()?, parts.next()?);
        Some((code(&OSIS, book.rsplit([':', '.']).next()?)?, chapter, verse))
    };
    for n in node.children() {
        if n.is_text() {
            if let Some((book, chapter, verse)) = *at { out.add(book, None, chapter, verse, n.text().unwrap_or_default()); }
            continue;
        }
        match n.tag_name().name() {
            "note" | "title" | "reference" | "header" | "rdg" | "figure" => {}
            "verse" if n.attribute("eID").is_some() => *at = None,
            "verse" => {
                let id = n.attribute("osisID").or(n.attribute("sID"));
                *at = id.and_then(place);
                if let (Some((book, chapter, first)), Some(last)) = (*at, id.and_then(|i| i.split_whitespace().last()).and_then(place)) {
                    if (last.0, last.1) == (book, chapter) { out.join(book, chapter, (first, last.2)); }
                }
                if n.has_children() { osis(n, at, out); *at = None; }
            }
            // The space between lines of poetry
            "l" | "lb" | "p" | "lg" | "q" => {
                if let Some((book, chapter, verse)) = *at { out.add(book, None, chapter, verse, " "); }
                osis(n, at, out);
            }
            _ => osis(n, at, out),
        }
    }
}

fn plain(node: Node, out: &mut String) {
    for n in node.children() {
        if n.is_text() { out.push_str(n.text().unwrap_or_default()); }
        else if n.tag_name().name().eq_ignore_ascii_case("br") { out.push(' '); }
        else if !["note", "caption", "xref", "remark"].iter().any(|t| n.tag_name().name().eq_ignore_ascii_case(t)) { plain(n, out); }
    }
}

fn number(n: Node, name: &str) -> usize { n.attribute(name).and_then(|v| v.trim().split('-').next()?.parse().ok()).unwrap_or(0) }

fn zefania(root: Node, out: &mut Text) {
    let is = |n: &Node, t: &str| n.tag_name().name().eq_ignore_ascii_case(t);
    for book in root.children().filter(|n| is(n, "BIBLEBOOK")) {
        let Ok(at) = u8::try_from(number(book, "bnumber")) else { continue };
        for chapter in book.children().filter(|n| is(n, "CHAPTER")) {
            let c = number(chapter, "cnumber");
            for verse in chapter.children().filter(|n| is(n, "VERS")) {
                let mut words = String::new();
                plain(verse, &mut words);
                let both = numbers(verse.attribute("vnumber").unwrap_or_default());
                out.add(at, book.attribute("bname"), c, both.0, &words);
                out.join(at, c, both);
            }
        }
    }
}

fn opensong(root: Node, out: &mut Text) {
    let is = |t: &'static str| move |n: &Node| n.tag_name().name() == t;
    for (i, book) in root.children().filter(is("b")).enumerate() {
        let name = book.attribute("n").unwrap_or_default();
        let Some(at) = find_book(name).ok().or_else(|| u8::try_from(i + 1).ok()) else { continue };
        for chapter in book.children().filter(is("c")) {
            for verse in chapter.children().filter(is("v")) {
                let mut words = String::new();
                plain(verse, &mut words);
                let (c, both) = (number(chapter, "n"), numbers(verse.attribute("n").unwrap_or_default()));
                out.add(at, Some(name), c, both.0, &words);
                // OpenSong writes the last verse in "t"
                out.join(at, c, (both.0, both.1.max(number(verse, "t"))));
            }
        }
    }
}

/// Headings and notes about the file, which are not part of a verse: the same names in USFM and USX.
fn aside(kind: &str) -> bool {
    matches!(kind, "s" | "r" | "d" | "sp" | "ms" | "mr" | "sr" | "sd" | "mt" | "mte" | "cl" | "cp" | "cd" | "qa" | "toc" | "toca" | "rem" | "ide" | "sts"
        | "usfm" | "is" | "ip" | "iot" | "io" | "h" | "imt" | "im" | "ie" | "ili" | "restore" | "lit")
}

fn usx(words: &str, out: &mut Text) {
    let Ok(doc) = roxmltree::Document::parse(words) else { return };
    #[derive(Default)]
    struct At { book: u8, name: String, chapter: usize, verse: usize }
    fn go(node: Node, at: &mut At, out: &mut Text) {
        for n in node.children() {
            if n.is_text() {
                if at.verse > 0 { out.add(at.book, Some(&at.name), at.chapter, at.verse, n.text().unwrap_or_default()); }
                continue;
            }
            let style = n.attribute("style").unwrap_or_default();
            let kind = style.trim_end_matches(|c: char| c.is_ascii_digit());
            match n.tag_name().name() {
                "book" => *at = At { book: n.attribute("code").and_then(|c| code(&USFM, c)).unwrap_or(0), ..At::default() },
                "chapter" => { if let Some(c) = n.attribute("number") { (at.chapter, at.verse) = (numbers(c).0, 0); } else { at.verse = 0; } }
                "verse" => match n.attribute("number").map(numbers) {
                    Some(both) => { at.verse = both.0; out.join(at.book, at.chapter, both); }
                    None => at.verse = 0,
                },
                "note" | "figure" | "sidebar" => {}
                "para" if kind == "h" || style == "toc2" => name(&mut at.name, n.descendants().filter(Node::is_text).filter_map(|t| t.text()).collect::<String>().trim()),
                "para" if aside(kind) => {}
                "para" | "row" | "cell" => {
                    if at.verse > 0 { out.add(at.book, Some(&at.name), at.chapter, at.verse, " "); }
                    go(n, at, out);
                }
                "char" if matches!(kind, "va" | "vp" | "rq" | "ca") => {}
                _ => go(n, at, out),
            }
        }
    }
    go(doc.root_element(), &mut At::default(), out);
}

/// The short name of a book, and the other one when it is all capitals: "Kejadian" before "KEJADIAN".
fn name(now: &mut String, new: &str) {
    let loud = |n: &str| !n.chars().any(char::is_lowercase) && n.chars().any(char::is_uppercase);
    if !new.is_empty() && (now.is_empty() || loud(now) && !loud(new)) { *now = new.to_owned(); }
}

/// Answers what stands after the code of the book in the first line.
fn usfm(words: &str, out: &mut Text) -> String {
    let mut title = String::new();
    let (mut book, mut called, mut chapter, mut verse, mut keep) = (0, String::new(), 0, 0, false);
    // "\" starts a marker; what follows it up to the next marker belongs to it
    let mut until: Option<String> = None;
    for piece in words.split('\\').skip(1) {
        // A closing marker ends at its star: in "\\w tha\\w*t" the "t" is part of the word
        let end = piece.find(|c: char| !(c.is_ascii_alphanumeric() || c == '+')).map_or(piece.len(), |i| i + usize::from(piece[i..].starts_with('*')));
        let (marker, body) = piece.split_at(end);
        let marker = marker.trim_start_matches('+');
        // A note ends with its own marker, and holds others
        if let Some(close) = &until {
            if marker == close { until = None; if keep { out.add(book, Some(&called), chapter, verse, body); } }
            continue;
        }
        let kind = marker.trim_end_matches(|c: char| c.is_ascii_digit());
        match kind {
            "id" => { book = body.split_whitespace().next().and_then(|c| code(&USFM, c)).unwrap_or(0); (chapter, verse, keep) = (0, 0, false); called.clear();
                title = body.trim_start().split_once(char::is_whitespace).map_or("", |(_, t)| t).trim_matches(|c: char| c == '-' || c.is_whitespace()).to_owned(); }
            "h" => name(&mut called, body.trim()),
            "toc" if marker == "toc2" => { name(&mut called, body.trim()); keep = false; }
            "c" => { chapter = body.trim().split(|c: char| !c.is_ascii_digit()).next().and_then(|n| n.parse().ok()).unwrap_or(0); verse = 0; keep = false; }
            "v" => {
                let body = body.trim_start();
                let (n, rest) = body.split_once(char::is_whitespace).unwrap_or((body, ""));
                let both = numbers(n);
                verse = both.0;
                out.join(book, chapter, both);
                keep = verse > 0;
                out.add(book, Some(&called), chapter, verse, rest);
            }
            "f" | "x" | "fe" | "ef" | "ex" | "fig" | "rq" | "va" | "vp" => until = Some(format!("{marker}*")),
            _ if aside(kind) => keep = false,
            "p" | "m" | "pi" | "mi" | "nb" | "pc" | "pr" | "po" | "pm" | "pmo" | "pmc" | "pmr" | "li" | "lim" | "lh" | "lf" | "q" | "qr" | "qc" | "qm" | "qd" | "b" | "tr" => {
                keep = verse > 0;
                if keep { out.add(book, Some(&called), chapter, verse, " "); out.add(book, Some(&called), chapter, verse, body); }
            }
            // "\w word|strong="H1"\w*": the word without its attributes
            _ if keep => {
                let body = if marker.ends_with('*') { body } else { body.strip_prefix(' ').unwrap_or(body).split('|').next().unwrap_or_default() };
                out.add(book, Some(&called), chapter, verse, body);
            }
            _ => {}
        }
    }
    title
}

#[cfg(test)]
mod tests {
    use super::*;

    fn file(name: &str, words: &str) -> Result<Bible, String> {
        let path = std::env::temp_dir().join(format!("mp-bible-{}-{name}", std::process::id()));
        std::fs::write(&path, words).unwrap();
        let bible = read(&path);
        std::fs::remove_file(&path).unwrap();
        bible
    }
    fn verse(b: &Bible, book: u8, chapter: usize, verse: usize) -> &str { &b.book(book).unwrap().chapters[chapter - 1][verse - 1] }

    /// A file made from a web page keeps the marks of HTML as text. "<<" is a quotation in others.
    #[test]
    fn marks_of_html_are_not_words_of_a_verse() {
        let z = r#"<XMLBIBLE biblename="Sample"><BIBLEBOOK bnumber="43" bname="John"><CHAPTER cnumber="1"><VERS vnumber="1">In &lt;i&gt;the&lt;/i&gt;&lt;br/&gt;beginning&amp;nbsp;was</VERS><VERS vnumber="2">&lt;&lt;Come and see&gt;&gt;, he said</VERS></CHAPTER></BIBLEBOOK></XMLBIBLE>"#;
        let usfm = "\\id JHN\n\\c 1\n\\p\n\\v 1 In <i>the</i> beginning&nbsp;was\n\\v 2 <<Come and see>>, he said";
        let csv = "book,chapter,verse,text\nJohn,1,1,In <i>the</i> beginning&nbsp;was\nJohn,1,2,\"<<Come and see>>, he said\"";
        for (name, words) in [("html.xml", z), ("html.usfm", usfm), ("html.csv", csv)] {
            let b = file(name, words).unwrap();
            assert_eq!(b.books[0].chapters[0][..2], ["In the beginning was", "<<Come and see>>, he said"], "{name}");
        }
    }

    #[test]
    fn osis_with_verses_as_containers_or_as_marks() {
        let b = file("a.xml", r#"<osis xmlns="http://www.bibletechnologies.net/2003/OSIS/namespace"><osisText osisIDWork="KJV" xml:lang="en"><header><work osisWork="KJV"><title>King James Version</title></work></header>
<div type="book" osisID="Gen"><chapter osisID="Gen.1"><title>Creation</title><verse osisID="Gen.1.1">In the <w>beginning</w> God<note>or gods</note> created.</verse></chapter></div>
<div type="book" osisID="Ps"><chapter sID="Ps.23"/><lg><l><verse sID="Ps.23.1" osisID="Ps.23.1"/>The LORD is my shepherd;</l><l>I shall not want.<verse eID="Ps.23.1"/></l></lg> loose</div></osisText></osis>"#).unwrap();
        assert_eq!((b.abbreviation.as_str(), b.name.as_str(), b.language.as_str()), ("KJV", "King James Version", "en"));
        assert_eq!(verse(&b, 1, 1, 1), "In the beginning God created.");
        assert_eq!(verse(&b, 19, 23, 1), "The LORD is my shepherd; I shall not want.");
        assert_eq!(b.books[1].name, "Psalms");
    }

    #[test]
    fn zefania_opensong_and_json() {
        let z = file("z.xml", r#"<?xml version="1.0"?><XMLBIBLE biblename="Alkitab Contoh"><INFORMATION><language>IND</language><identifier>ALC</identifier></INFORMATION><BIBLEBOOK bnumber="43" bname="Yoh"><CHAPTER cnumber="3"><VERS vnumber="16">Karena <gr str="1">begitu</gr><NOTE>x</NOTE> besar</VERS></CHAPTER></BIBLEBOOK></XMLBIBLE>"#).unwrap();
        assert_eq!((z.abbreviation.as_str(), z.language.as_str(), z.books[0].name.as_str()), ("ALC", "id", "Yohanes"));
        assert_eq!(verse(&z, 43, 3, 16), "Karena begitu besar");
        let o = file("My Bible.xml", r#"<bible><b n="Genesis"><c n="1"><v n="1">In the beginning</v></c></b></bible>"#).unwrap();
        assert_eq!(verse(&o, 1, 1, 1), "In the beginning");
        let j = file("j.json", &serde_json::to_string(&o).unwrap()).unwrap();
        assert_eq!(j.books.len(), 1);
    }

    #[test]
    fn usfm_leaves_notes_and_headings_out() {
        let b = file("43JHN.usfm", "\\id JHN test\n\\h John\n\\mt1 John\n\\c 3\n\\s1 The new birth\n\\p\n\\v 16 For \\w Go|strong=\"G2316\"\\w*d so\\f + \\fr 3:16 \\ft a note\\f* loved\n\\q1 the \\add whole\\add* world\n\\s1 A heading\n\\p\n\\v 17-18 Next\n\\id TOB\n\\c 1\n\\v 1 Out").unwrap();
        assert_eq!(b.books.len(), 1);
        assert_eq!(verse(&b, 43, 3, 16), "For God so loved the whole world");
        assert_eq!(verse(&b, 43, 3, 17), "Next");
    }

    /// A zip as the sites give it: the files that hold the Bible, and pages about it.
    fn zipped(name: &str, files: &[(&str, &str)]) -> Result<Bible, String> {
        use std::io::Write;
        let mut zip = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
        for (name, words) in files {
            zip.start_file(*name, zip::write::SimpleFileOptions::default()).unwrap();
            zip.write_all(words.as_bytes()).unwrap();
        }
        let path = std::env::temp_dir().join(format!("mp-bible-{}-{name}", std::process::id()));
        std::fs::write(&path, zip.finish().unwrap().into_inner()).unwrap();
        let bible = read(&path);
        std::fs::remove_file(&path).unwrap();
        bible
    }

    #[test]
    fn a_zip_of_ebible_says_its_name_language_and_licence() {
        let b = zipped("spa_usfm.zip", &[
            ("copr.htm", "<html><title>Santa Biblia  </title><h2>The Holy Bible in Spanish</h2><p>copyright © 1909 <a href=\"x\">Somebody</a><br />\nLanguage: <a href='http://www.ethnologue.org/language/spa' class='x'>español</a>"),
            ("02-GENspa.usfm", "\\id GEN\n\\h GÉNESIS\n\\toc2 Génesis\n\\c 1\n\\p\n\\v 1-2 EN el principio\n\\v 3 Y dijo\n\\v 4a uno\n\\v 4b dos"),
            ("__MACOSX/._02-GENspa.usfm", "x"),
        ]).unwrap();
        assert_eq!((b.name.as_str(), b.language.as_str(), b.copyright.as_str(), b.books[0].name.as_str()), ("Santa Biblia", "es", "copyright © 1909 Somebody", "Génesis"));
        assert_eq!((verse(&b, 1, 1, 1), verse(&b, 1, 1, 2), verse(&b, 1, 1, 4)), ("EN el principio", "(1:1)", "uno dos"));
        let shown = crate::bible::parse_reference("Kej 1:2").unwrap();
        assert_eq!(b.verses(&shown[0]), [(1, 1, "EN el principio")], "a reference inside joined verses opens them");
    }

    #[test]
    fn a_package_of_propresenter_holds_usx_with_its_names() {
        let usx = r#"<usx version="3.0"><book code="JHN" style="id">x</book><para style="h">Yohanes</para><chapter number="3" style="c"/><para style="s1">Judul</para>
<para style="p"><verse number="16" style="v" sid="JHN 3:16"/>Karena <char style="wj">begitu</char><note style="f"><char style="ft">catatan</char></note></para><para style="q1">besar<verse eid="JHN 3:16"/></para><chapter eid="JHN 3"/></usx>"#;
        let b = zipped("a.rvbible", &[("USX_1/JHN.usx", usx), ("USX_2/JHN.usx", usx), ("rvmetadata.xml", "<RVBibleMetadata><name>Contoh</name><abbreviation>CTH</abbreviation></RVBibleMetadata>")]).unwrap();
        assert_eq!((b.name.as_str(), b.abbreviation.as_str(), b.language.as_str()), ("Contoh", "CTH", "id"));
        assert_eq!((b.books.len(), verse(&b, 43, 3, 16)), (1, "Karena begitu besar"), "the second copy of a book adds nothing");
    }

    #[test]
    fn plain_references_accept_unicode_spaces_and_two_column_tables() {
        let lines = file("spaced.txt", "GEN\u{a0}1:1 First line\n1 John\u{3000}4:8 Second line\n").unwrap();
        assert_eq!(verse(&lines, 1, 1, 1), "First line");
        assert_eq!(verse(&lines, 62, 4, 8), "Second line");
        let single = file("single.txt", "GEN 1:1 Single line").unwrap();
        assert_eq!(verse(&single, 1, 1, 1), "Single line");
        let short = file("short.csv", "GEN 1:1,One\nGEN 1:2,Two").unwrap();
        assert_eq!(verse(&short, 1, 1, 2), "Two");
        for separator in [',', ';', '|', '\t'] {
            let csv = format!("reference{separator}text\nGEN 1:1{separator}First line\nJHN 1:1{separator}\"Second, line\"");
            let table = file("pairs.csv", &csv).unwrap();
            assert_eq!(verse(&table, 43, 1, 1), "Second, line");
        }
    }

    #[test]
    fn invalid_numbers_do_not_change_the_neighbouring_verses() {
        let xml = r#"<XMLBIBLE><BIBLEBOOK bnumber="257"><CHAPTER cnumber="1"><VERS vnumber="1">Other</VERS></CHAPTER></BIBLEBOOK>
            <BIBLEBOOK bnumber="1"><CHAPTER cnumber="0"><VERS vnumber="1-2">Heading</VERS></CHAPTER>
            <CHAPTER cnumber="1"><VERS vnumber="0-1">Title</VERS><VERS vnumber="1-2">First</VERS></CHAPTER></BIBLEBOOK></XMLBIBLE>"#;
        let bible = file("numbers.xml", xml).unwrap();
        assert_eq!(verse(&bible, 1, 1, 1), "First");
        assert_eq!(verse(&bible, 1, 1, 2), "(1:1)");
        let first = "\\id GEN\n\\c 1\n\\v 1 First";
        let other = "\\id GEN\n\\c 1\n\\v 1-2 Second";
        let copy = zipped("copies.zip", &[("a.usfm", first), ("b.usfm", other)]).unwrap();
        assert_eq!(copy.books[0].chapters[0], ["First"]);
    }

    #[test]
    fn tables_with_and_without_names_of_columns() {
        let a = file("a.csv", "id,book,chapter,verse,text\n1,Kejadian,1,1,\"Pada mulanya, Allah \"\"menciptakan\"\"\"\n2,Kejadian,1,2,Bumi belum berbentuk\n").unwrap();
        assert_eq!((a.language.as_str(), verse(&a, 1, 1, 1)), ("id", "Pada mulanya, Allah \"menciptakan\""));
        let b = file("b.csv", "43;3;16;For God so loved the world\n43;3;17;For God did not send his Son\n62;4;8;God is love, and we know it\n").unwrap();
        assert_eq!((verse(&b, 43, 3, 17), verse(&b, 62, 4, 8)), ("For God did not send his Son", "God is love, and we know it"));
        let c = file("c.txt", "GEN 1:1 In the beginning\n1JN 4:8 God is love\nREV 22:21 Amen\n").unwrap();
        assert_eq!((verse(&c, 1, 1, 1), verse(&c, 62, 4, 8), c.books[0].name.as_str()), ("In the beginning", "God is love", "Genesis"));
        assert!(file("d.csv", "name,price,number,text\nBread,1,2,a loaf of bread from the shop\nMilk,2,3,a bottle of milk from the shop\n").is_err());
        assert!(file("readme.txt", "Thank you.\nRead this first.\nVersion 1.2 of the program.\n").is_err());
    }

    #[test]
    fn databases_of_openlp_and_mybible() {
        let made = |name: &str, sql: &str| {
            let path = std::env::temp_dir().join(format!("mp-bible-{}-{name}", std::process::id()));
            let _ = std::fs::remove_file(&path);
            rusqlite::Connection::open(&path).unwrap().execute_batch(sql).unwrap();
            let bible = read(&path);
            std::fs::remove_file(&path).unwrap();
            bible
        };
        let o = made("o.sqlite", "PRAGMA journal_mode=WAL; CREATE TABLE metadata(key, value); INSERT INTO metadata VALUES('version', 'Alkitab Kami'), ('copyright', '© LAI');
            CREATE TABLE book(id INTEGER, book_reference_id INTEGER, name TEXT); INSERT INTO book VALUES(1, 43, 'Yohanes'), (2, 70, 'Tobit');
            CREATE TABLE verse(id INTEGER, book_id INTEGER, chapter INTEGER, verse INTEGER, text TEXT); INSERT INTO verse VALUES(1, 1, 3, 16, 'Karena begitu besar'), (2, 2, 1, 1, 'Tobit');").unwrap();
        assert_eq!((o.name.as_str(), o.copyright.as_str(), o.books.len(), verse(&o, 43, 3, 16)), ("Alkitab Kami", "© LAI", 1, "Karena begitu besar"));
        // A local row ID must never stand in for an unsupported book number.
        assert!(made("extra.sqlite", "CREATE TABLE book(id INTEGER, book_reference_id INTEGER, name TEXT);
            INSERT INTO book VALUES(1, 70, 'Extra');
            CREATE TABLE verse(book_id INTEGER, chapter INTEGER, verse INTEGER, text TEXT);
            INSERT INTO verse VALUES(1, 1, 1, 'Other');").is_err());
        let m = made("m.SQLite3", "CREATE TABLE info(name, value); INSERT INTO info VALUES('description', 'Contoh'), ('language', 'id');
            CREATE TABLE books(book_number NUMERIC, short_name TEXT, long_name TEXT); INSERT INTO books VALUES(500, 'Yoh', 'Yohanes'), (170, 'Tob', 'Tobit');
            CREATE TABLE verses(book_number NUMERIC, chapter NUMERIC, verse NUMERIC, text TEXT);
            INSERT INTO verses VALUES(170, 1, 1, 'Tobit'), (500, 3, 16, '<pb/>Karena<S>3779</S> <J>begitu</J> besar<f>[1]</f> <n>catatan</n>');").unwrap();
        assert_eq!((m.name.as_str(), m.language.as_str(), m.books.len(), verse(&m, 43, 3, 16)), ("Contoh", "id", 1, "Karena begitu besar"));
    }

    #[test]
    fn other_files_are_refused() {
        assert!(file("x.xml", "<settings/>").is_err() && file("y.xml", "no").is_err() && file("w.usfm", "nothing").is_err() && file("v.json", "{}").is_err());
    }
}
