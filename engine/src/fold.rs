//! Letters without their accents, for searches and names: "Giăng" is typed as "Giang", "João" as "Joao".

// U+00C0..=U+024F and U+1E00..=U+1EFF (0: no single letter, kept). ui/lib/plan/plan.dart has the same tables.
const LATIN: &[u8; 400] = b"aaaaaa\0ceeeeiiiidnooooo\0ouuuuy\0\0aaaaaa\0ceeeeiiiidnooooo\0ouuuuy\0y\
aaaaaaccccccccddddeeeeeeeeeegggggggghhhhiiiiiiiiii\0\0jjkkkllllllllllnnnnnnnnnoooooo\0\0rrrrrrssssssssttttttuuuuuuuuuuuuwwyyyzzzzzzs\
bbbb\0\0\0\0\0dddd\0\0\0\0ffg\0\0\0ikkl\0\0nn\0oo\0\0pp\0\0\0\0\0ttttuu\0vyyzz\0\0\0\0\0\0\0\0\0\0\0\0\0\0\0\0\0\0\0\0\0\0aaiioouuuuuuuuuu\0aaaa\0\0ggggkkoooo\0\0j\0\0\0gg\0\0nnaa\0\0\0\0aaaaeeeeiiiioooorrrruuuusstt\0\0hh\0\0\0\0\0\0aaeeooooooooyy\0\0\0\0\0\0accltsz\0\0bu\0eejj\0\0rryy";
const LATIN_MORE: &[u8; 256] = b"aabbbbbbccddddddddddeeeeeeeeeeffgghhhhhhhhhhiiiikkkkkkllllllllmmmmmmnnnnnnnnoooooooopppprrrrrrrrssssssssssttttttttuuuuuuuuuuvvvvwwwwwwwwwwxxxxyyzzzzzzhtwy\0\0\0\0\0\0aaaaaaaaaaaaaaaaaaaaaaaaeeeeeeeeeeeeeeeeiiiioooooooooooooooooooooooouuuuuuuuuuuuuuyyyyyyyy\0\0\0\0\0\0";

/// `c` without its accent, or None when it is a combining accent on its own.
pub fn letter(c: char) -> Option<char> {
    let kept = |folded: u8| if folded == 0 { c } else { folded as char };
    match c as u32 {
        0x300..=0x36F => None,
        n @ 0xC0..=0x24F => Some(kept(LATIN[n as usize - 0xC0])),
        n @ 0x1E00..=0x1EFF => Some(kept(LATIN_MORE[n as usize - 0x1E00])),
        0x401 | 0x451 => Some('е'), // Russian ё is mostly typed as е
        _ => Some(c),
    }
}

/// A sign that belongs to the letter before it, so it never ends a word: accents, the signs that join or silence
/// letters in the scripts of India and Southeast Asia, vowel points, tones and invisible joiners.
pub fn is_mark(c: char) -> bool {
    matches!(c as u32,
        0x300..=0x36F | 0x483..=0x487 | 0x591..=0x5BD | 0x5BF | 0x5C1..=0x5C2 | 0x5C4..=0x5C7 | 0x610..=0x61A | 0x64B..=0x65F | 0x670
        | 0x6D6..=0x6DC | 0x93C | 0x94D | 0x951..=0x954 | 0x9BC | 0x9CD | 0xA3C | 0xA4D | 0xABC | 0xACD | 0xB3C | 0xB4D | 0xBCD | 0xC4D
        | 0xCBC | 0xCCD | 0xD4D | 0xDCA | 0xE47..=0xE4E | 0xEC8..=0xECE | 0x1037 | 0x1039..=0x103A | 0x135D..=0x135F | 0x17C6..=0x17D3
        | 0x200C..=0x200D | 0x3099..=0x309A)
}

#[cfg(test)]
mod tests {
    #[test]
    fn accents_are_taken_off() {
        let fold = |s: &str| s.chars().filter_map(super::letter).flat_map(char::to_lowercase).collect::<String>();
        for (typed, plain) in [
            ("Đêm thánh vô cùng", "dem thanh vo cung"), ("Chúa ở cùng con, Đấng Cứu Thế", "chua o cung con, dang cuu the"),
            ("Thưở ấy, người dựng", "thuo ay, nguoi dung"), ("Mântuirea și Țara", "mantuirea si tara"), ("Quão grande és Tu", "quao grande es tu"),
            ("nǐ hǎo lǜ", "ni hao lu"), ("Łódź ŝ ß", "lodz s ß"), ("Ёлка", "елка"), ("e\u{301}", "e"), ("約翰福音 요한", "約翰福音 요한"),
        ] {
            assert_eq!(fold(typed), plain);
        }
    }
}
