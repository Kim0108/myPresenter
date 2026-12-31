//! Bibles that stand in tables: databases of OpenLP, MyBible, MySword and e-Sword, Excel and CSV, plain lines
//! ("GEN 1:1 In the beginning"), and JSON of any of the usual shapes.

use super::{Bible, Node, OSIS, Text, USFM, code, find_book, markup, numbers, text};
use std::collections::HashMap;
use std::io::Read;

/// The numbers that MyBible gives to the 66 books.
const MYBIBLE: [i64; 66] = [
    10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140, 150, 160, 190, 220, 230, 240, 250, 260, 290, 300, 310, 330, 340, 350, 360, 370, 380,
    390, 400, 410, 420, 430, 440, 450, 460, 470, 480, 490, 500, 510, 520, 530, 540, 550, 560, 570, 580, 590, 600, 610, 620, 630, 640, 650, 660, 670,
    680, 690, 700, 710, 720, 730,
];
/// Names of columns, without spaces and accents: the book, chapter, verse, words, and a reference that says all three.
const COLUMNS: [&[&str]; 5] = [
    &["book", "bookid", "booknumber", "bookname", "booknr", "b", "kitab", "namakitab", "libro", "livro", "livre", "buch", "boek"],
    &["chapter", "chapternumber", "chapternr", "c", "pasal", "bab", "capitulo", "chapitre", "kapitel", "hoofdstuk"],
    &["verse", "versenumber", "versenr", "v", "ayat", "versiculo", "verset", "vers"],
    &["text", "scripture", "versetext", "t", "content", "words", "isi", "teks", "isiayat", "firman", "texto", "texte"],
    &["reference", "ref", "verseid", "referensi", "referencia"],
];

fn column(name: &str) -> Option<usize> {
    let name: String = name.chars().filter_map(crate::fold::letter).filter(|c| c.is_alphanumeric()).flat_map(char::to_lowercase).collect();
    COLUMNS.iter().position(|names| names.contains(&name.as_str()))
}

fn book(name: &str) -> Option<u8> {
    let name = name.trim().trim_end_matches('.');
    if let Ok(n) = name.parse::<u8>() { return (1..=66).contains(&n).then_some(n); }
    if name.len() < 2 && name.is_ascii() { return None; }
    code(&USFM, name).or_else(|| code(&OSIS, name)).or_else(|| find_book(name).ok())
}

/// "Gen 1:1" and "1 Yoh 3.16-17": the name of the book, the chapter and the verses.
fn reference(words: &str) -> Option<(&str, usize, (usize, usize))> {
    let (name, place) = words.trim().rsplit_once(char::is_whitespace).filter(|(_, p)| p.starts_with(|c: char| c.is_ascii_digit()))?;
    let (chapter, verses) = place.split_once([':', '.', ','])?;
    let both = numbers(verses);
    Some((name.trim(), chapter.parse().ok()?, both)).filter(|r| r.2.0 > 0 && book(r.0).is_some())
}

/// Words with marks of HTML, MyBible ("<S>430</S>"), MySword ("<TS>A heading<Ts>", "<WH430>") or e-Sword, as plain text.
pub(super) fn without_tags(words: &str) -> String {
    if words.contains("\\cf") || words.contains("\\par") || words.starts_with("{\\rtf") {
        return crate::import::rtf::plain_text(format!("{{\\rtf1\\ansi {words}}}").as_bytes());
    }
    if !words.contains(['<', '&']) { return words.to_owned(); }
    let mut out = String::with_capacity(words.len());
    let mut rest = words;
    while let Some((before, after)) = rest.split_once('<') {
        out.push_str(before);
        // "<<" opens a quotation, not a tag
        if after.starts_with('<') {
            let words = after.trim_start_matches('<');
            out.push_str(&rest[before.len()..rest.len() - words.len()]);
            rest = words;
            continue;
        }
        let Some((tag, tail)) = after.split_once('>').filter(|(t, _)| t.starts_with(|c: char| c.is_ascii_alphabetic() || c == '/' || c == '!')) else {
            out.push('<');
            rest = after;
            continue;
        };
        rest = tail;
        let name = tag.trim_end_matches('/').split_whitespace().next().unwrap_or_default();
        // What stands between these is a number of Strong, a note or a heading
        let end = match name {
            "S" | "m" | "f" | "n" | "h" | "not" | "num" | "sup" | "script" | "style" => Some(format!("</{name}>")),
            "TS" | "TS1" | "TS2" | "TS3" => Some("<Ts>".to_owned()),
            "RF" => Some("<Rf>".to_owned()),
            _ => None,
        };
        if let Some(end) = end.filter(|_| !tag.ends_with('/')) {
            if let Some((_, tail)) = rest.split_once(end.as_str()) { rest = tail; }
        }
        if matches!(name.trim_start_matches('/'), "br" | "pb" | "p" | "t" | "div" | "li" | "CM" | "CL" | "h1" | "h2" | "td") { out.push(' '); }
    }
    out.push_str(rest);
    markup::letters(&out).into_owned()
}

/// Tells which column is what from their names, or from what stands in them.
fn columns(rows: &[Vec<String>]) -> Option<([Option<usize>; 5], bool)> {
    let mut at = [None; 5];
    for (i, name) in rows.first()?.iter().enumerate() {
        if let Some(c) = column(name) { at[c].get_or_insert(i); }
    }
    let whole = |at: &[Option<usize>; 5]| at[3].is_some() && (at[4].is_some() || at[..3].iter().all(Option::is_some));
    if whole(&at) { return Some((at, true)); }
    // No names: look at some rows from the whole table
    let sample: Vec<&Vec<String>> = rows.iter().step_by((rows.len() / 200).max(1)).collect();
    let width = sample.iter().map(|r| r.len()).max()?;
    let most = |fits: &dyn Fn(&str) -> bool, c: usize| sample.iter().filter(|r| r.get(c).is_some_and(|w| fits(w))).count() * 10 >= sample.len() * 9;
    if width == 2 {
        // A short verse can be shorter than its reference.
        let c = (0..2).find(|c| most(&|w| reference(w).is_some(), *c))?;
        return Some(([None, None, None, Some(1 - c), Some(c)], false));
    }
    let letters = |c: usize| sample.iter().filter_map(|r| r.get(c)).map(|w| w.chars().count()).sum::<usize>();
    let words = (0..width).max_by_key(|c| letters(*c))?;
    if letters(words) < sample.len() * 8 { return None; }
    at = [None; 5];
    at[3] = Some(words);
    if let Some(c) = (0..width).find(|c| *c != words && most(&|w| reference(w).is_some(), *c)) { at[4] = Some(c); return Some((at, false)); }
    let whole_numbers: Vec<usize> = (0..width).filter(|c| *c != words && most(&|w| w.trim().parse::<u32>().is_ok(), *c)).collect();
    let [.., chapter, verse] = whole_numbers[..] else { return None };
    (at[1], at[2]) = (Some(chapter), Some(verse));
    at[0] = (0..width).find(|c| ![words, chapter, verse].contains(c) && most(&|w| w.trim().parse::<u32>().is_err() && book(w).is_some(), *c))
        .or_else(|| whole_numbers.len().checked_sub(3).map(|i| whole_numbers[i]));
    at[0].is_some().then_some((at, false))
}

fn table(rows: &[Vec<String>], out: &mut Text) {
    let Some((at, named)) = columns(rows) else { return };
    let cell = |row: &Vec<String>, c: usize| at[c].and_then(|i| row.get(i)).map(|w| w.trim().to_owned()).unwrap_or_default();
    let mut books: HashMap<String, Option<u8>> = HashMap::new();
    for row in &rows[usize::from(named)..] {
        let whole = cell(row, 4);
        let (name, chapter, both) = match reference(&whole) {
            Some((name, chapter, both)) => (name.to_owned(), chapter, both),
            None if at[0].is_some() => (cell(row, 0), numbers(&cell(row, 1)).0, numbers(&cell(row, 2))),
            None => continue,
        };
        let Some(number) = *books.entry(name.clone()).or_insert_with(|| book(&name)) else { continue };
        put(out, number, &name, chapter, both, &cell(row, 3));
    }
}

fn put(out: &mut Text, book: u8, name: &str, chapter: usize, both: (usize, usize), words: &str) {
    // A number or a code such as "GEN" is no name to show
    let name = Some(name).filter(|n| n.chars().any(char::is_alphabetic) && code(&USFM, n).is_none() && code(&OSIS, n).is_none());
    out.add(book, name, chapter, both.0, &without_tags(words));
    out.join(book, chapter, both);
}

/// CSV and other tables in plain text, and lines that start with their reference.
pub(super) fn lines(words: &str, out: &mut Text) {
    let mut lines = words.lines().filter(|l| !l.trim().is_empty());
    let Some(first) = lines.next() else { return };
    let sample: Vec<&str> = lines.take(20).collect();
    let marks = ['\t', '|', ';', ','];
    // A named table can have just two columns and line breaks inside a quoted verse.
    let mark = marks.into_iter().find(|m| first.contains(*m) && columns(&cells(first, *m)).is_some_and(|(_, named)| named))
        .or_else(|| marks.into_iter().find(|m| first.contains(*m) && sample.iter().all(|l| l.contains(*m))));
    if let Some(mark) = mark { table(&cells(words, mark), out); }
    if !out.books.is_empty() { return; }
    let mut books: HashMap<String, Option<u8>> = HashMap::new();
    for line in words.lines() {
        // "1 Yoh 3:16 Karena": the first word with a chapter and a verse ends the reference
        let Some((at, word)) = line.match_indices(char::is_whitespace).map(|(i, space)| i + space.len()).filter_map(|i| Some((i, line[i..].split_whitespace().next()?)))
            .take(6).find(|(_, w)| w.starts_with(|c: char| c.is_ascii_digit()) && w.contains([':', '.'])) else { continue };
        let Some((chapter, verses)) = word.split_once([':', '.']) else { continue };
        let (name, Ok(chapter)) = (line[..at].trim().to_owned(), chapter.parse()) else { continue };
        let Some(number) = *books.entry(name.clone()).or_insert_with(|| book(&name)) else { continue };
        let rest = line[at..].trim_start().strip_prefix(word).unwrap_or_default();
        put(out, number, &name, chapter, numbers(verses), rest.trim());
    }
}

/// The cells of a table in text, also with quotes, and with line ends inside them.
fn cells(words: &str, mark: char) -> Vec<Vec<String>> {
    let (mut rows, mut row, mut cell, mut quoted) = (Vec::new(), Vec::new(), String::new(), false);
    let mut all = words.chars().peekable();
    while let Some(c) = all.next() {
        match c {
            '"' if quoted && all.peek() == Some(&'"') => { cell.push('"'); all.next(); }
            '"' if quoted => quoted = false,
            '"' if cell.trim().is_empty() => { quoted = true; cell.clear(); }
            c if c == mark && !quoted => row.push(std::mem::take(&mut cell)),
            '\n' if !quoted => {
                row.push(std::mem::take(&mut cell).trim_end_matches('\r').to_owned());
                if row.iter().any(|c| !c.trim().is_empty()) { rows.push(std::mem::take(&mut row)); } else { row.clear(); }
            }
            c => cell.push(c),
        }
    }
    row.push(cell);
    if row.iter().any(|c| !c.trim().is_empty()) { rows.push(row); }
    rows
}

pub(super) fn excel(bytes: &[u8], out: &mut Text) -> Result<(), String> {
    let mut zip = zip::ZipArchive::new(std::io::Cursor::new(bytes)).map_err(|e| e.to_string())?;
    let mut part = |name: &str| -> Option<String> {
        let mut bytes = Vec::new();
        zip.by_name(name).ok()?.take(super::MOST_BYTES).read_to_end(&mut bytes).ok()?;
        Some(text(&bytes))
    };
    let words = |n: Node| n.descendants().filter(|t| t.tag_name().name() == "t").filter_map(|t| t.text()).collect::<String>();
    let shared: Vec<String> = part("xl/sharedStrings.xml").and_then(|x| {
        let doc = roxmltree::Document::parse(&x).ok()?;
        Some(doc.root_element().children().filter(|n| n.tag_name().name() == "si").map(words).collect())
    }).unwrap_or_default();
    for sheet in 1..=70 {
        let Some(x) = part(&format!("xl/worksheets/sheet{sheet}.xml")) else { if sheet > 1 { break } else { continue } };
        let doc = roxmltree::Document::parse(&x).map_err(|e| e.to_string())?;
        let rows: Vec<Vec<String>> = doc.descendants().filter(|n| n.tag_name().name() == "row").map(|row| {
            let mut cells: Vec<String> = Vec::new();
            for c in row.children().filter(|n| n.tag_name().name() == "c") {
                // "B7" is the second column; an empty cell is left out of the file
                let at = c.attribute("r").map_or(cells.len(), |r| r.bytes().take_while(u8::is_ascii_uppercase).fold(0, |n, b| n * 26 + usize::from(b - b'A') + 1).max(1) - 1);
                if at > 100 { continue; }
                if cells.len() <= at { cells.resize(at + 1, String::new()); }
                let value = c.children().find(|n| n.tag_name().name() == "v").and_then(|v| v.text()).unwrap_or_default();
                cells[at] = match c.attribute("t") {
                    Some("s") => value.parse::<usize>().ok().and_then(|i| shared.get(i)).cloned().unwrap_or_default(),
                    Some("inlineStr") => words(c),
                    _ => value.strip_suffix(".0").unwrap_or(value).to_owned(),
                };
            }
            cells
        }).filter(|r| r.iter().any(|c| !c.trim().is_empty())).collect();
        table(&rows, out);
    }
    Ok(())
}

pub(super) fn database(bytes: &[u8], bible: &mut Bible, out: &mut Text) -> Result<(), String> {
    let error = |e: rusqlite::Error| format!("the database cannot be read: {e}");
    let mut bytes = bytes.to_vec();
    // A database in write-ahead mode cannot be opened from memory. The two bytes say how to write it, and we only read.
    if bytes.len() > 100 { bytes[18] = 1; bytes[19] = 1; }
    let mut db = rusqlite::Connection::open_in_memory().map_err(error)?;
    db.deserialize_read_exact("main", bytes.as_slice(), bytes.len(), true).map_err(error)?;
    let field = |row: &rusqlite::Row, i: usize| match row.get_ref(i) {
        Ok(rusqlite::types::ValueRef::Text(t) | rusqlite::types::ValueRef::Blob(t)) => text(t),
        Ok(rusqlite::types::ValueRef::Integer(n)) => n.to_string(),
        _ => String::new(),
    };
    let quoted = |name: &str| format!("\"{}\"", name.replace('"', "\"\""));
    let rows = |sql: &str| -> Result<Vec<Vec<String>>, String> {
        let mut query = db.prepare(sql).map_err(error)?;
        let width = query.column_count();
        let rows = query.query_map([], |r| Ok((0..width).map(|i| field(r, i)).collect())).map_err(error)?;
        rows.collect::<Result<_, _>>().map_err(error)
    };
    let mut tables: Vec<(String, Vec<String>)> = Vec::new();
    for name in rows("SELECT name FROM sqlite_master WHERE type IN ('table', 'view')")?.into_iter().flatten() {
        let columns = rows(&format!("PRAGMA table_info({})", quoted(&name)))?.into_iter().filter_map(|mut r| (r.len() > 1).then(|| r.swap_remove(1))).collect();
        tables.push((name, columns));
    }
    let table = |name: &str| tables.iter().find(|(n, _)| n.eq_ignore_ascii_case(name));
    let has = |columns: &[String], name: &str| columns.iter().any(|c| c.eq_ignore_ascii_case(name));

    // The books: MyBible has numbers of its own, OpenLP counts them in the order of the file
    let mut books: HashMap<String, (u8, String)> = HashMap::new();
    let mybible = table("books").or(table("books_all")).filter(|(_, c)| has(c, "book_number") && has(c, "long_name"));
    if let Some((name, _)) = mybible {
        for row in rows(&format!("SELECT book_number, long_name FROM {}", quoted(name)))? {
            let number = row[0].parse::<i64>().ok().and_then(|n| MYBIBLE.iter().position(|m| *m == n));
            if let Some(i) = number { books.insert(row[0].clone(), (i as u8 + 1, row[1].clone())); }
        }
    }
    let openlp = table("book").filter(|(_, c)| has(c, "id") && has(c, "book_reference_id") && has(c, "name"));
    if openlp.is_some() {
        for row in rows("SELECT id, book_reference_id, name FROM book")? {
            let number = row[1].parse::<u8>().ok().filter(|n| (1..=66).contains(n)).or_else(|| if row[1].is_empty() { book(&row[2]) } else { None });
            if let Some(n) = number { books.insert(row[0].clone(), (n, row[2].clone())); }
        }
    }
    for (name, columns) in &tables {
        let find = |c: usize| columns.iter().find(|n| column(n) == Some(c)).map(|n| quoted(n));
        let (Some(b), Some(c), Some(v), Some(t)) = (find(0), find(1), find(2), find(3)) else { continue };
        for row in rows(&format!("SELECT {b}, {c}, {v}, {t} FROM {}", quoted(name)))? {
            let own = if mybible.is_some() || openlp.is_some() {
                books.get(&row[0]).cloned()
            } else {
                book(&row[0]).map(|n| (n, row[0].clone()))
            };
            let Some((number, called)) = own else { continue };
            put(out, number, &called, numbers(&row[1]).0, numbers(&row[2]), &row[3]);
        }
        if !out.books.is_empty() { break; }
    }

    // What the database says about itself: a name and a value in each row, or one row with everything
    let mut about: HashMap<String, String> = HashMap::new();
    for (name, columns) in &tables {
        if !matches!(name.to_lowercase().as_str(), "metadata" | "info" | "details" | "meta") { continue; }
        let all = rows(&format!("SELECT * FROM {}", quoted(name)))?;
        if columns.len() == 2 {
            for row in all { about.insert(row[0].to_lowercase(), row[1].clone()); }
        } else if let Some(row) = all.into_iter().next() {
            for (c, value) in columns.iter().zip(row) { about.insert(c.to_lowercase(), value); }
        }
    }
    let say = |names: &[&str]| names.iter().filter_map(|n| about.get(*n)).map(|v| without_tags(v).split_whitespace().collect::<Vec<_>>().join(" "))
        .find(|v| !v.is_empty() && v.chars().count() <= 400).unwrap_or_default();
    bible.name = say(&["title", "name", "version", "description"]);
    bible.abbreviation = say(&["abbreviation"]);
    bible.language = Some(say(&["language", "lang"])).filter(|l| (2..=3).contains(&l.len())).unwrap_or_default();
    bible.copyright = say(&["copyright", "rights"]);
    Ok(())
}

/// JSON of other programs: books with chapters with verses, as lists or by name, or one long list of verses.
pub(super) fn json(bytes: &[u8], bible: &mut Bible, out: &mut Text) -> Result<(), String> {
    use serde_json::Value;
    let first = |a: String, b: String| if a.is_empty() { b } else { a };
    let whole: Value = serde_json::from_str(&text(bytes)).map_err(|e| e.to_string())?;
    // FreeShow: [id, {…}]
    let v = match &whole { Value::Array(a) if a.len() == 2 && a[0].is_string() && a[1].is_object() => &a[1], v => v };
    let word = |v: &Value| match v { Value::String(s) => s.clone(), Value::Number(n) => n.to_string(), _ => String::new() };
    let get = |v: &Value, names: &[&str]| names.iter().filter_map(|n| v.get(n)).map(word).find(|w| !w.is_empty()).unwrap_or_default();
    // Each part with its number or name: the place in a list, or the key
    fn parts<'a>(v: &'a Value) -> Vec<(String, &'a Value)> {
        match v {
            Value::Array(a) => a.iter().enumerate().map(|(i, v)| ((i + 1).to_string(), v)).collect(),
            Value::Object(o) => o.iter().map(|(k, v)| (k.clone(), v)).collect(),
            _ => Vec::new(),
        }
    }
    let list = |v: &'_ Value, name: &str| v.get(name).filter(|l| l.is_array() || l.is_object()).cloned();
    for source in [Some(v), v.get("metadata"), v.get("info")].into_iter().flatten() {
        for (field, names) in [(&mut bible.name, &["name", "title", "translation", "version"][..]), (&mut bible.abbreviation, &["abbreviation", "abbrev", "shortname"][..]),
            (&mut bible.language, &["language", "lang"][..]), (&mut bible.copyright, &["copyright", "rights", "license"][..])] {
            if field.is_empty() { *field = get(source, names); }
        }
    }
    if bible.language.len() > 3 && !bible.language.contains('-') { bible.language.clear(); }
    let flat = list(v, "verses").or_else(|| v.is_array().then(|| v.clone())).filter(|l| l.get(0).is_some_and(|r| r.get("chapter").is_some() && r.get("verse").is_some()));
    if let Some(flat) = flat {
        for (_, row) in parts(&flat) {
            let (number, name) = (get(row, &["book", "book_id", "book_number", "bookId"]), get(row, &["book_name", "bookName", "book"]));
            if let Some(b) = book(&number).or_else(|| book(&name)) {
                put(out, b, &name, numbers(&get(row, &["chapter"])).0, numbers(&get(row, &["verse"])), &get(row, &["text", "content", "t"]));
            }
        }
        return Ok(());
    }
    let books = list(v, "books").unwrap_or_else(|| v.clone());
    for (key, b) in parts(&books) {
        let name = first(get(b, &["name", "book", "bookName", "abbrev", "id"]), key.clone());
        let number = [get(b, &["number", "bnumber", "nr"]), name.clone(), key].iter().find_map(|n| book(n));
        let Some(number) = number else { continue };
        for (key, chapter) in parts(&list(b, "chapters").unwrap_or_else(|| b.clone())) {
            let c = numbers(&first(get(chapter, &["number", "chapter", "nr"]), key)).0;
            for (key, verse) in parts(&list(chapter, "verses").unwrap_or_else(|| chapter.clone())) {
                let own = word(verse);
                let (at, words) = if own.is_empty() { (first(get(verse, &["number", "verse", "nr"]), key), get(verse, &["text", "value", "content", "t"])) } else { (key, own) };
                put(out, number, &name, c, numbers(&at), &words);
            }
        }
    }
    Ok(())
}
