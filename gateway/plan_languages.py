"""The languages a song can have (contracts/myplan/languages.json)."""
import unicodedata

from aiohttp import web

LANGUAGES = {
    "id": "Indonesian", "en": "English", "zh": "Chinese", "zh_Hans": "Chinese (Simplified)",
    "zh_Hant": "Chinese (Traditional)", "af": "Afrikaans", "bbc": "Batak Toba", "ceb": "Cebuano",
    "cs": "Czech", "da": "Danish", "de": "German", "es": "Spanish", "fi": "Finnish", "fil": "Filipino",
    "fr": "French", "hi": "Hindi", "hu": "Hungarian", "it": "Italian", "ja": "Japanese",
    "jv": "Javanese", "ko": "Korean", "la": "Latin", "ms": "Malay", "nia": "Nias", "nl": "Dutch",
    "no": "Norwegian", "pl": "Polish", "pt": "Portuguese", "ro": "Romanian", "ru": "Russian",
    "su": "Sundanese", "sv": "Swedish", "sw": "Swahili", "ta": "Tamil", "th": "Thai", "uk": "Ukrainian",
    "vi": "Vietnamese", "yo": "Yoruba", "zu": "Zulu", "akb": "Batak Angkola", "am": "Amharic",
    "ar": "Arabic", "ban": "Balinese", "bg": "Bulgarian", "bn": "Bengali", "bts": "Batak Simalungun",
    "btx": "Batak Karo", "ca": "Catalan", "cy": "Welsh", "ee": "Ewe", "el": "Greek", "et": "Estonian",
    "fa": "Persian", "fj": "Fijian", "gu": "Gujarati", "ha": "Hausa", "haw": "Hawaiian", "he": "Hebrew",
    "hil": "Hiligaynon", "hr": "Croatian", "ht": "Haitian Creole", "hy": "Armenian", "ig": "Igbo",
    "ilo": "Ilocano", "is": "Icelandic", "ka": "Georgian", "km": "Khmer", "kn": "Kannada",
    "lg": "Luganda", "ln": "Lingala", "lo": "Lao", "lt": "Lithuanian", "lus": "Mizo", "lv": "Latvian",
    "mg": "Malagasy", "mi": "Māori", "ml": "Malayalam", "mr": "Marathi", "my": "Burmese", "ne": "Nepali",
    "nij": "Dayak Ngaju", "ny": "Chichewa", "om": "Oromo", "pa": "Punjabi", "rw": "Kinyarwanda",
    "sda": "Toraja", "si": "Sinhala", "sk": "Slovak", "sl": "Slovenian", "sm": "Samoan", "sn": "Shona",
    "sq": "Albanian", "sr": "Serbian", "st": "Sesotho", "te": "Telugu", "tet": "Tetum", "tn": "Tswana",
    "to": "Tongan", "tpi": "Tok Pisin", "tr": "Turkish", "tw": "Twi", "ur": "Urdu", "xh": "Xhosa",
}
# The booth protocol of the languages that came after protocol 91.
NEWER = {
    "zh_Hans": 93, "zh_Hant": 93, "akb": 92, "am": 92, "ar": 92, "ban": 92, "bg": 92, "bn": 92,
    "bts": 92, "btx": 92, "ca": 92, "cy": 92, "ee": 92, "el": 92, "et": 92, "fa": 92, "fj": 92, "gu": 92,
    "ha": 92, "haw": 92, "he": 92, "hil": 92, "hr": 92, "ht": 92, "hy": 92, "ig": 92, "ilo": 92,
    "is": 92, "ka": 92, "km": 92, "kn": 92, "lg": 92, "ln": 92, "lo": 92, "lt": 92, "lus": 92, "lv": 92,
    "mg": 92, "mi": 92, "ml": 92, "mr": 92, "my": 92, "ne": 92, "nij": 92, "ny": 92, "om": 92, "pa": 92,
    "rw": 92, "sda": 92, "si": 92, "sk": 92, "sl": 92, "sm": 92, "sn": 92, "sq": 92, "sr": 92, "st": 92,
    "te": 92, "tet": 92, "tn": 92, "to": 92, "tpi": 92, "tr": 92, "tw": 92, "ur": 92, "xh": 92,
}


def song_language(code):
    return isinstance(code, str) and (code in LANGUAGES or typed(code))


def typed(name):
    """A language outside the list goes by the name that somebody typed. It never starts like a code."""
    return (2 <= len(name) <= 40 and name[0].isalpha() and not "a" <= name[0] <= "z" and all(name.split(" "))
            and all(c.isalnum() or c in " ()'’-" or unicodedata.category(c)[0] == "M" for c in name))


def supported(snapshot, *codes):
    """A booth before protocol 91 knows three languages, and each later one those of its time."""
    booth = snapshot.get("planProtocol", 0)
    return all(code in ("", "en", "id", "zh") or booth >= NEWER.get(code, 91 if code in LANGUAGES else 93) for code in codes)


def check_booth(snapshot, *codes):
    if not supported(snapshot, *codes):
        raise web.HTTPConflict(text="Update myPresenter at the booth to send the song language.")


def lyric_codes(groups):
    pairs = [slide["lyricLanguages"] for group in groups for slide in group["slides"] if slide.get("lyricLanguages")]
    return {code for pair in pairs for code in (pair["source"], *(t["language"] for t in pair["translations"]))}
