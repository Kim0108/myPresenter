//! The languages a song can have, and which one a text is in. `contracts/myplan/languages.json` lists them for every
//! client. ui/lib/edit/lyric_languages.dart and myPlan's lyric-lines.ts recognise them in the same way.

use std::collections::HashSet;
use std::sync::LazyLock;

struct Signs {
    code: String,
    /// The script, as pairs of first and last letter.
    letters: Vec<(char, char)>,
    /// Letters that only this language has.
    own: Vec<char>,
    words: HashSet<String>,
}

struct Languages {
    codes: Vec<String>,
    /// Languages with everyday words.
    spoken: Vec<Signs>,
    /// Languages that their script shows, the narrow ones first.
    scripts: Vec<Signs>,
    /// The two scripts of Chinese, by the letters that only one of them has.
    chinese: Vec<Signs>,
}

static LANGUAGES: LazyLock<Languages> = LazyLock::new(|| {
    #[derive(serde::Deserialize)]
    struct Row {
        code: String,
        #[serde(default)]
        letters: String,
        #[serde(default)]
        own: String,
        #[serde(default)]
        words: String,
    }
    #[derive(serde::Deserialize)]
    struct File {
        languages: Vec<Row>,
        scripts: Vec<String>,
    }
    let file: File = serde_json::from_str(include_str!("../../contracts/myplan/languages.json")).expect("languages.json");
    let signs = |row: &Row| {
        let mut letters = Vec::new();
        let mut rest = row.letters.chars().peekable();
        while let Some(first) = rest.next() {
            let last = if rest.next_if_eq(&'-').is_some() { rest.next().unwrap_or(first) } else { first };
            letters.push((first, last));
        }
        Signs { code: row.code.clone(), letters, own: row.own.chars().collect(), words: row.words.split_whitespace().map(str::to_owned).collect() }
    };
    Languages {
        codes: file.languages.iter().map(|l| l.code.clone()).collect(),
        spoken: file.languages.iter().filter(|l| !l.words.is_empty()).map(signs).collect(),
        scripts: file.scripts.iter().filter_map(|c| file.languages.iter().find(|l| l.code == *c)).map(signs).collect(),
        chinese: file.languages.iter().filter(|l| l.code.starts_with("zh_")).map(signs).collect(),
    }
});

pub fn codes() -> impl Iterator<Item = &'static str> {
    LANGUAGES.codes.iter().map(String::as_str)
}

pub fn known(code: &str) -> bool {
    codes().any(|c| c == code) || typed(code)
}

/// A language outside the list goes by the name that somebody typed. It never starts like a code.
fn typed(name: &str) -> bool {
    (2..=40).contains(&name.chars().count())
        && name.starts_with(|c: char| c.is_alphabetic() && !c.is_ascii_lowercase())
        && name.chars().all(|c| c.is_alphanumeric() || crate::fold::is_mark(c) || " ()'’-".contains(c))
        && name.split(' ').all(|word| !word.is_empty())
}

/// The words of a text in small letters. A mark on a letter belongs to its word, also in Devanagari and Burmese.
pub fn words(text: &str) -> HashSet<String> {
    text.to_lowercase()
        .split(|c: char| !(c.is_alphabetic() || crate::fold::is_mark(c) || matches!(c, '\'' | '’')))
        .map(|w| w.trim_matches(['\'', '’']))
        .filter(|w| !w.is_empty())
        .map(str::to_owned)
        .collect()
}

/// The language of a text. None when it is unknown or two languages are mixed. Chinese whose letters are the same in
/// both scripts is plain "zh".
pub fn recognise(text: &str) -> Option<&'static str> {
    let words = words(text);
    let small = text.to_lowercase();
    let own = |l: &Signs| if small.chars().filter(|c| l.own.contains(c)).take(2).count() == 2 { 3 } else { 0 };
    let count = |code: &str| LANGUAGES.spoken.iter().find(|l| l.code == code).map_or(0, |l| l.words.iter().filter(|w| words.contains(*w)).count());
    let plain = |w: &String| w.bytes().all(|b| b.is_ascii_lowercase());
    let listed = &LANGUAGES.spoken.iter().find(|l| l.code == "id").expect("Indonesian").words;
    let english = count("en");
    let indonesian = words.iter()
        .filter(|w| listed.contains(*w) || w.len() > 3 && plain(w) && ["ku", "mu", "nya"].iter().any(|end| w.ends_with(end)))
        .count();
    let (mut best, mut second, mut code) = (0, 0, "");
    for l in LANGUAGES.spoken.iter().filter(|l| !matches!(l.code.as_str(), "en" | "id" | "ms")) {
        let n = l.words.iter().filter(|w| words.contains(*w)).count() + own(l);
        if n > best {
            (best, second, code) = (n, best, l.code.as_str());
        } else {
            second = second.max(n);
        }
    }
    if best >= 3 && best > second && best * 2 > english.max(indonesian) * 3 { return Some(code); }
    let written = |l: &Signs| text.chars().filter(|c| l.letters.iter().any(|(a, b)| a <= c && c <= b)).take(2).count() == 2;
    if let Some(l) = LANGUAGES.scripts.iter().find(|l| written(l)) { return Some(&l.code); }
    let han = text.chars().filter(|c| ('\u{3400}'..='\u{9fff}').contains(c)).count();
    if han >= 2 {
        if han <= words.iter().filter(|w| plain(w)).count() { return None; }
        let own = |l: &Signs| text.chars().filter(|c| l.own.contains(c)).count();
        let most = LANGUAGES.chinese.iter().map(own).max().unwrap_or(0);
        let mut script = LANGUAGES.chinese.iter().filter(|l| own(l) == most);
        return Some(match (script.next(), script.next()) { (Some(l), None) => &l.code, _ => "zh" });
    }
    if english >= 2 && english > indonesian * 2 { return Some("en"); }
    if indonesian >= 2 && indonesian > english * 2 { return Some(if count("ms") >= 2 { "ms" } else { "id" }); }
    None
}

#[cfg(test)]
mod tests {
    #[test]
    fn the_examples_of_the_contract_are_recognised() {
        let shared: serde_json::Value = serde_json::from_str(include_str!("../../contracts/myplan/languages.json")).unwrap();
        for g in shared["guesses"].as_array().unwrap() {
            let (text, code) = (g["text"].as_str().unwrap(), g["code"].as_str().unwrap());
            assert_eq!((text, super::recognise(text)), (text, Some(code)));
            assert!(super::known(code));
        }
        for name in shared["names"]["accepted"].as_array().unwrap() { assert!(super::known(name.as_str().unwrap()), "{name}"); }
        for name in shared["names"]["refused"].as_array().unwrap() { assert!(!super::known(name.as_str().unwrap()), "{name}"); }
        for text in ["Alleluia", "我爱你 In the morning", ""] { assert_eq!(super::recognise(text), None, "{text}"); }
    }
}
