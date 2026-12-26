//! The names of song sections in the languages churches paste lyrics in: "Reff", "Coro", "2. Strophe", "副歌", "1절".

use std::collections::{HashMap, HashSet};
use std::sync::LazyLock;

/// The group name and the words for it, in any spelling: [`key`] takes off accents, spaces and marks.
const KINDS: [(&str, &str); 10] = [
    ("Verse", "verse vers bait verso versus estrofa estrofe couplet strophe strofa strofe zwrotka sloka sakeisto versszak \
        beti ubeti berso bersikulo taludtod phienkhuc kitica vargu pantins posmas salm pennill kouple vese erindi stanza \
        ivesi temana ndima igitero andininy nkyekyem amaokwu couplets dortluk whiti fuaiupu qaqana pauku \
        στροφή κουπλέ տուն სტროფი კუპლეტი куплет строфа стих בית פסוק مقطع المقطع بيت البيت العدد بند انترا قطعه አንቀጽ ቁጥር \
        अंतरा अन्तरा पद छंद श्लोक चरण कडवे कडवं वर्स অন্তরা পদ স্তবক ਅੰਤਰਾ ਪਦ ਬੰਦ અંતરા અંતરો કડી ପଦ சரணம் చరణం ಚರಣ ചരണം පදය පද \
        ท่อน ท่อนที่ ข้อ ข้อที่ บท บทที่ เวิร์ส ຂໍ້ ທ່ອນ ບົດ វគ្គ ល្បះ អង្គ အပိုဒ် \
        主歌 正歌 節 节 段 番 절 벌스 ヴァース Aメロ"),
    ("Chorus", "chorus reff ref refrein refrain refraine koor coro estribillo refrao ritornello refren refrang omkvaed omkved kehrvers \
        kertosae kertosakeisto koro kiitikio kibwagizo pambio diepkhuc dk pripjev pripev odpev priedainis piedziedajums refraan refreni \
        refrenas refrens vidlag nakarat tornada cytgan corws ikhorasi khorase koorase korasi kolasi inyikirizo fiverenana egbe \
        nnyeso koros korihi korus antifona hook \
        ρεφρέν επωδός կրկներգ მისამღერი припев приспів приспев пріспев פזמון القرار قرار اللازمة لازمة كورس الكورس کورس مکھڑا استھائی \
        همخوانی برگردان ترجیع አዝማች कोरस मुखड़ा टेक स्थायी धृपद ध्रुवपद ধুয়া কোরাস স্থায়ী ਕੋਰਸ ਸਥਾਈ કોરસ ટેક ધ્રુવપદ କୋରସ பல்லவி கோரஸ் \
        పల్లవి కోరస్ ಪಲ್ಲವಿ ಕೋರಸ್ പല്ലവി കോറസ് කෝරස් ධ්‍රැවපදය คอรัส ร้องรับ รับ สร้อย ประสานเสียง ฮุก ฮุค ท่อนฮุก ท่อนฮุค ท่อนรับ ท่อนสร้อย \
        ຮ້ອງຮັບ ຄໍຣັສ បន្ទរ កូរ៉ាស់ ထပ်ဆို ထပ်ဆိုရန် ကိုးရပ်စ် \
        副歌 和唱 复歌 復歌 サビ おりかえし 折り返し くりかえし コーラス 후렴 후렴구 코러스"),
    ("PreChorus", "prechorus prereff praref prareff precoro preestribillo prerefrao prerefrain prerefrein prerefren \
        preritornello prerefrang tiendiepkhuc προρεφρέν предприпев קדםפזמון प्रीकोरस அனுபல்லவி అనుపల్లవి ಅನುಪಲ್ಲವಿ അനുപല്ലവി \
        พรีคอรัส พรีฮุก พรีฮุค ก่อนฮุก ก่อนฮุค ท่อนส่ง 導歌 导歌 預副歌 预副歌 前副歌 Bメロ 프리코러스"),
    ("Bridge", "bridge jembatan puente ponte pont brucke bruecke brug most punte silta tulay daraja kopru tiltas tilts bru ibhuloho \
        γέφυρα կամուրջ ხიდი бридж мост גשר جسر الجسر بريدج بریج ब्रिज ব্রিজ ਬ੍ਰਿਜ બ્રિજ பிரிட்ஜ் బ్రిడ్జ్ ಬ್ರಿಡ್ಜ್ ബ്രിഡ്ജ് \
        บริดจ์ บริดจ สะพาน ท่อนเชื่อม 橋段 桥段 橋 桥 ブリッジ Cメロ 브릿지 브리지"),
    ("Ending", "ending penutup akhir final fin finale schluss slot wakas mwisho avslutning zakonczenie zaver befejezes zaras \
        τέλος концовка окончание סיום خاتمة الخاتمة النهاية پایان समापन முடிவு ముగింపు จบ ท่อนจบ បញ្ចប់ \
        結尾 结尾 尾聲 尾声 エンディング 엔딩"),
    ("Intro", "intro introduccion introducao introduction introduzione einleitung inleiding inledning wstep uvod daodau giris bevezeto \
        εισαγωγή вступление вступ увод פתיחה مقدمة المقدمة مقدمه प्रस्तावना อินโทร 前奏 イントロ 전주 인트로"),
    ("Interlude", "interlude musik instrumental interludio zwischenspiel tussenspel intermezzo mellanspel mezihra giantau kozjatek \
        ορχηστρικό проигрыш програш מעבר موسيقى موسیقی संगीत ดนตรี โซโล่ 間奏 间奏 간주"),
    ("Outro", "outro 尾奏 アウトロ 후주 아웃트로"),
    ("Coda", "coda кода コーダ 코다"),
    ("Tag", "tag 태그"),
];
/// Everyday words that name a section only with a number: Vietnamese "Câu 1", "Lời 2", "Đoạn 3", Batak and Malay "Ayat 1",
/// Javanese "Pada 2", Turkish "Kıta 1".
const NUMBERED: &str = "cau loi doan ayat pada kita ese pants stih aya baiti shairi bet beit part";
/// "Ulangi Reff", "Back to Chorus", "Zurück zum Refrain", "回副歌": the words around the name of a section that comes again.
const AGAIN: &str = "ulangi ulang kembali ke back to the repeat again repetir repita repite volver voltar al ao a au aan reprise reprendre \
    wiederholen wiederholung zuruck zum herhaal herhaling terug naar ripeti ripetere torna till igen tilbake tilbage powtorz opakovat \
    повтор повторить повторити к до ulitin balik sa rudia laplai lap lai";
const AGAIN_JOINED: [&str; 11] = ["回到", "重複", "重复", "回", "กลับไป", "ร้องซ้ำ", "ซ้ำ", "다시", "반복", "くりかえし", "もう一度"];
/// "2 kali", "2 veces", "2 раза": how often it is sung.
const TIMES: &str = "x kali times time veces vez vezes fois mal keer volte volta gange ganger раза раз рази razy krat kertaa szer beses mara \
    φορές فعه مرات مرة بار دفعہ बार वेळा বার முறை సార్లు ತಡವೆ തവണ වාරයක් ครั้ง รอบ lan 次 遍 回 번";

/// A word as the lists hold it: lower case, letters only, without accents.
fn key(word: &str) -> String {
    word.chars().filter_map(crate::fold::letter).filter(|c| c.is_alphabetic() || *c == 'ー').flat_map(char::to_lowercase).collect()
}

fn listed(words: &'static str) -> HashSet<String> {
    words.split_whitespace().map(key).collect()
}

/// The group name for a section word in any of the languages ("Reff" and "Refrão" play as the Chorus).
pub fn kind(word: &str, numbered: bool) -> Option<&'static str> {
    static KNOWN: LazyLock<HashMap<String, &'static str>> = LazyLock::new(|| {
        let mut known = HashMap::new();
        for (kind, words) in KINDS {
            for word in words.split_whitespace() { known.entry(key(word)).or_insert(kind); }
        }
        known
    });
    static WITH_NUMBER: LazyLock<HashSet<String>> = LazyLock::new(|| listed(NUMBERED));
    let word = key(word);
    KNOWN.get(&word).copied().or_else(|| (numbered && WITH_NUMBER.contains(&word)).then_some("Verse"))
}

/// Whether `word` only says that a section comes again ("Ulangi", "Back", "to").
pub fn again(word: &str) -> bool {
    static KNOWN: LazyLock<HashSet<String>> = LazyLock::new(|| listed(AGAIN));
    KNOWN.contains(&key(word))
}

/// The word without a "back to" in front, in a language that writes no spaces: "回到副歌" is "副歌".
pub fn without_again(word: &str) -> &str {
    AGAIN_JOINED.iter().find_map(|again| word.strip_prefix(again).filter(|rest| kind(rest, false).is_some())).unwrap_or(word)
}

/// Whether `word` counts how often a section is sung ("2 kali", "2 veces").
pub fn times(word: &str) -> bool {
    static KNOWN: LazyLock<HashSet<String>> = LazyLock::new(|| listed(TIMES));
    KNOWN.contains(&key(word))
}

/// The digits of every script as 0 to 9: "१", "١", "๑" and "１" are "1".
pub fn digits(text: &str) -> String {
    const ZEROS: [u32; 17] = [0x660, 0x6F0, 0x966, 0x9E6, 0xA66, 0xAE6, 0xB66, 0xBE6, 0xC66, 0xCE6, 0xD66, 0xDE6, 0xE50, 0xED0, 0x1040, 0x17E0, 0xFF10];
    text.chars().map(|c| ZEROS.iter().find_map(|zero| (c as u32).checked_sub(*zero).filter(|n| *n < 10))
        .map_or(c, |n| char::from(b'0' + n as u8))).collect()
}

/// The number that starts a line of a hymn, and the words behind it: "2. Alam raya", "२) ...", "二、奇異恩典", "3 Stille Nacht".
pub fn verse_number(line: &str) -> Option<(u32, &str)> {
    let line = line.trim_start();
    let numeral = |c: char| digits(c.encode_utf8(&mut [0; 4])).starts_with(|c: char| c.is_ascii_digit());
    let mut end = line.find(|c| !numeral(c)).unwrap_or(line.len());
    let chinese = end == 0;
    if chinese { end = line.find(|c| !"一二三四五六七八九十".contains(c)).unwrap_or(line.len()); }
    let number = value(&digits(&line[..end])).filter(|n| (1..=30).contains(n))?;
    let rest = &line[end..];
    let text = rest.trim_start_matches(['.', ')', '．', '、', '）', '。', '।', '։', '-', '–', ':', '：']);
    let marked = text.len() < rest.len();
    let words = text.trim_start();
    // "10,000 reasons", "3x", "三一真神" and "2" alone are words, a count or a heading
    (words.starts_with(char::is_alphabetic) || words.starts_with(['"', '“', '«', '¡', '¿', '\'', '‘', '’', '「', '('])).then_some(())?;
    (marked || !chinese && words.len() < rest.len()).then_some((number, words))
}

/// A heading with its number behind the word, in plain digits and brackets: "【第二節】" is "[節 2]", "1. Strophe" is
/// "Strophe 1". Other text comes back as it is.
pub fn plain(heading: &str) -> String {
    let text: String = digits(heading).chars().map(|c| match c {
        '【' | '〔' | '［' | '（' | '〈' | '《' => '[',
        '】' | '〕' | '］' | '）' | '〉' | '》' => ']',
        '：' => ':',
        '．' | '。' | '、' => '.',
        '\u{3000}' => ' ',
        _ => c,
    }).collect();
    let bare = text.trim_matches(|c: char| "[]():.-*#".contains(c) || c.is_whitespace());
    let bare = bare.strip_prefix('第').unwrap_or(bare).trim_start();
    let numeral = |c: char| c.is_ascii_digit() || "一二三四五六七八九十".contains(c);
    // the number before the word
    let end = bare.find(|c| !numeral(c)).unwrap_or(bare.len());
    let (before, word) = bare.split_at(end);
    if let Some(n) = value(before) {
        let word = word.strip_prefix("er ").or_else(|| word.strip_prefix("e ")).or_else(|| word.strip_prefix("de ")).unwrap_or(word);
        let word = word.trim_start_matches(['.', 'ª', 'º', '°', '-', ' ']);
        if kind(word, true).is_some() { return format!("[{word} {n}]"); }
    }
    // a numeral of Chinese and Japanese behind the word
    let start = bare.char_indices().rev().take_while(|(_, c)| "一二三四五六七八九十".contains(*c)).last().map_or(bare.len(), |(i, _)| i);
    let (word, after) = bare.split_at(start);
    match value(after) {
        Some(n) if kind(word, true).is_some() => format!("[{word} {n}]"),
        _ => text,
    }
}

/// "3", "三", "十二": the number, up to 99.
fn value(digits: &str) -> Option<u32> {
    if let Ok(n) = digits.parse::<u32>() { return (n < 100).then_some(n); }
    let digit = |s: &str| "一二三四五六七八九".chars().position(|d| s.chars().eq([d])).map(|i| i as u32 + 1);
    match digits.split_once('十') {
        None => digit(digits),
        Some((tens, ones)) => Some(10 * if tens.is_empty() { 1 } else { digit(tens)? } + if ones.is_empty() { 0 } else { digit(ones)? }),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_number_goes_behind_the_word() {
        for (typed, plain_text) in [
            ("【第二節】", "[節 2]"), ("第十二节", "[节 12]"), ("1절", "[절 1]"), ("2. Strophe", "[Strophe 2]"), ("1er couplet", "[couplet 1]"),
            ("2ª estrofa", "[estrofa 2]"), ("主歌一", "[主歌 1]"), ("副歌", "副歌"), ("Verse 1", "Verse 1"), ("2.", "2."), ("１番", "[番 1]"),
            ("三一真神", "三一真神"), ("1 Juan", "1 Juan"),
        ] {
            assert_eq!(plain(typed), plain_text, "{typed}");
        }
        assert_eq!((kind("Câu", true), kind("Câu", false), kind("Điệp khúc", false)), (Some("Verse"), None, Some("Chorus")));
    }
}
