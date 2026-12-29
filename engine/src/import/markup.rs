//! Codes that other programs leave between the words of a song or a verse: a page break of OpenLyrics or OpenLP, and
//! marks of HTML. FreeShow keeps the page breaks of a song that came from OpenLP as text (#31), so a reader cannot trust
//! that words are only words. Songs, Bibles and pasted lyrics all pass here.

use std::borrow::Cow;
use std::sync::LazyLock;

use regex::{Captures, Regex};

/// Stands for a page break in the result of [plain]. It is white space, so a line with nothing else counts as empty.
pub const PAGE: char = '\u{c}';

/// `<p style="page-break-after: always;"/>`, also when the angle brackets are lost, and `[---]` and `[--}{--]` of OpenLP.
static BREAK: LazyLock<Regex> = LazyLock::new(|| Regex::new(
    r#"(?i)\n?(?:(?:</?\s*|\b)p\s+style\s*=\s*["'“”]?\s*(?:page-)?break-(?:after|before)\s*:\s*(?:always|page)\s*;?\s*["'“”]?\s*/?>?(?:\s*</p>)?|\[--(?:-|\}\{--)\])\n?"#).expect("pattern"));
/// "---[Verse:1]---", as the editor of OpenLP shows it
static HEADING: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?m)^[ \t]*-{2,}\[([^\]:\n]+):?([^\]\n]*)\]-{2,}[ \t]*$").expect("pattern"));
static LINE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(?i)</?(?:br|p|div|li|ul|ol|tr|h[1-6])(?:\s[^<>]*)?/?>").expect("pattern"));
/// Only names of HTML: "<<" opens a quotation in some Bibles, and a song may have words between angle brackets.
static TAG: LazyLock<Regex> = LazyLock::new(|| Regex::new(
    r"(?i)</?(?:b|i|u|s|em|strong|span|font|a|sub|sup|small|big|center|mark|tt|img|html|body|td)(?:\s[^<>]*)?/?>").expect("pattern"));
static ENTITY: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|([a-z]{2,6}));").expect("pattern"));

/// `&nbsp;`, `&#8217;` and `&#x2019;` as the letter they stand for.
pub(super) fn letters(words: &str) -> Cow<'_, str> {
    if !words.contains('&') { return words.into(); }
    ENTITY.replace_all(words, |c: &Captures| {
        let code = c.get(1).and_then(|n| n.as_str().parse().ok()).or_else(|| u32::from_str_radix(c.get(2)?.as_str(), 16).ok());
        let letter = match c.get(3).map(|n| n.as_str()) {
            None => code.and_then(char::from_u32).filter(|c| !c.is_control()),
            Some("nbsp") => Some(' '),
            Some("quot") => Some('"'),
            Some("apos") => Some('\''),
            Some("lt") => Some('<'),
            Some("gt") => Some('>'),
            Some("amp") => Some('&'),
            Some("copy") => Some('©'),
            Some("lsquo") => Some('‘'),
            Some("rsquo") => Some('’'),
            Some("ldquo") => Some('“'),
            Some("rdquo") => Some('”'),
            Some("ndash") => Some('–'),
            Some("mdash") => Some('—'),
            Some("hellip") => Some('…'),
            Some(_) => None,
        };
        letter.map_or_else(|| c[0].to_owned(), String::from)
    })
}

/// The words alone. A page break becomes a line with [PAGE], a line break of HTML a new line.
pub fn plain(words: &str) -> Cow<'_, str> {
    if !words.contains(['<', '&', '[', '\r', '\u{b}', '\u{2028}', '\u{2029}']) && !words.contains("break-") { return words.into(); }
    let words = letters(words);
    let words = words.replace("\r\n", "\n").replace(['\r', '\u{b}', '\u{2028}', '\u{2029}'], "\n");
    let words = BREAK.replace_all(&words, "\n\u{c}\n");
    let words = HEADING.replace_all(&words, "[$1 $2]");
    let words = LINE.replace_all(&words, "\n");
    TAG.replace_all(&words, "").into_owned().into()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The lyric fields of myPresenter and myPlan follow the same examples.
    #[test]
    fn codes_of_other_programs_are_not_words() {
        let examples: Vec<serde_json::Value> = serde_json::from_str(include_str!("../../../contracts/myplan/lyric-codes.json")).unwrap();
        for e in &examples {
            let (pasted, words) = (e["pasted"].as_str().unwrap(), e["words"].as_str().unwrap());
            let slides = plain(pasted).split(PAGE).map(|p| p.trim().to_owned()).collect::<Vec<_>>().join("\n\n");
            assert_eq!(slides, words, "{pasted}");
        }
    }

    #[test]
    fn words_that_only_look_like_codes_stay() {
        for words in ["(p) style and grace", "Rock &roll; on", "Lord, <Lord>"] { assert_eq!(plain(words), words); }
    }
}
