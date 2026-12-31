//! Opens a WOFF2 font (https://www.w3.org/TR/WOFF2/) whose tables are stored as they are, such as the Chinese font
//! of the operator window. The packed outlines of TrueType (`glyf`, `loca`, `hmtx`) are not read: those fonts give None.

const TAGS: &[u8; 63 * 4] = b"cmapheadhheahmtxmaxpnameOS/2postcvt fpgmglyflocaprepCFF VORGEBDTEBLCgasphdmxkernLTSHPCLTVDMXvheavmtx\
BASEGDEFGPOSGSUBEBSCJSTFMATHCBDTCBLCCOLRCPALSVG sbixacntavarbdatblocbslncvarfdscfeatfmtxfvargvarhsty\
justlcarmortmorxopbdproptrakZapfSilfGlatGlocFeatSill";

pub fn open(file: &[u8]) -> Option<Vec<u8>> {
    let short = |at: usize| Some(u16::from_be_bytes(file.get(at..at + 2)?.try_into().ok()?) as usize);
    let long = |at: usize| Some(u32::from_be_bytes(file.get(at..at + 4)?.try_into().ok()?) as usize);
    if file.get(..4)? != b"wOF2" || file.get(4..8)? == b"ttcf" {
        return None;
    }
    let (count, packed) = (short(12)?, long(20)?);
    let mut at = 48;
    let mut byte = || { at += 1; file.get(at - 1).copied() };
    let mut tables = Vec::new();
    for _ in 0..count {
        let flags = byte()?;
        let tag: [u8; 4] = match flags & 63 {
            63 => [byte()?, byte()?, byte()?, byte()?],
            known => TAGS[known as usize * 4..][..4].try_into().ok()?,
        };
        // Version 0 means "as it is", except for glyf and loca, where 3 does
        if flags >> 6 != if matches!(&tag, b"glyf" | b"loca") { 3 } else { 0 } {
            return None;
        }
        let mut len = 0usize;
        for i in 0..5 {
            let b = byte()?;
            len = len << 7 | (b & 127) as usize;
            if b < 128 { break } else if i == 4 { return None }
        }
        tables.push((tag, len));
    }
    let mut data = Vec::new();
    brotli_decompressor::BrotliDecompress(&mut file.get(at..at.checked_add(packed)?)?, &mut data).ok()?;

    // The same tables with the directory of an OpenType file, which is sorted by name
    let mut from = 0usize;
    let mut found = Vec::new();
    for (tag, len) in tables {
        found.push((tag, data.get(from..from.checked_add(len)?)?));
        from += len;
    }
    found.sort_by_key(|t| t.0);
    let power = count.checked_ilog2()?;
    let mut font = file[4..8].to_vec();
    for n in [count, 16 << power, power as usize, (count * 16).checked_sub(16 << power)?] {
        font.extend((n as u16).to_be_bytes());
    }
    let mut offset = 12 + 16 * count;
    for (tag, table) in &found {
        font.extend(tag);
        for n in [0, offset, table.len()] { font.extend((n as u32).to_be_bytes()) } // nothing here reads the checksum
        offset += table.len().next_multiple_of(4);
    }
    for (_, table) in &found {
        font.extend(*table);
        font.resize(font.len().next_multiple_of(4), 0);
    }
    Some(font)
}
