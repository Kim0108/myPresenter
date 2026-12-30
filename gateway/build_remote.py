"""Build the same Remote Web assets for the gateway and for artifact checks."""
import json
from pathlib import Path

# The languages of the pages and of the Remote app, each under its own name. The English text is the key of every other file.
TEXTS = Path(__file__).with_name("texts")
LANGUAGES = json.loads((TEXTS / "languages.json").read_text())


def texts(code):
    body = "{}" if code == "en" else (TEXTS / f"{code}.json").read_text()
    compact = lambda value: json.dumps(value, ensure_ascii=False, separators=(",", ":"))
    return f"globalThis.languageNames={compact(LANGUAGES)};\nglobalThis.texts={compact(json.loads(body))};\n".encode()


def language(request):
    """The language that this visitor chose, else the first one of the browser that the pages have."""
    chosen = request.cookies.get("mp_language")
    if chosen in LANGUAGES:
        return chosen
    for wanted in request.headers.get("Accept-Language", "").split(","):
        tag = wanted.split(";")[0].strip().lower().replace("_", "-").split("-")
        if tag[0] == "zh":
            return "zh-Hant" if {"hant", "tw", "hk", "mo"} & set(tag) else "zh-Hans"
        # Android and older browsers can still use the first code of Indonesian.
        tag[0] = {"in": "id"}.get(tag[0], tag[0])
        for code in LANGUAGES:
            if code.split("-")[0] == tag[0]:
                return code
    return "en"


def speak(page, code):
    """The page names its language and gets the texts before its own script runs."""
    page = page.replace(b'<html lang="en">', f'<html lang="{code}">'.encode(), 1)
    return page.replace(b"<script src=", f'<script src="/remote/texts/{code}.js"></script>\n<script src='.encode(), 1)


def build():
    # The booth also serves phone.html directly on the LAN. On the public
    # origin CSP requires an external script, including the speaker portal.
    root = Path(__file__).parent
    before, payload = (root / "phone.html").read_bytes().split(b"<script>")
    controller, after = payload.split(b"</script>")
    script = b"\n".join([controller, (root / "speaker.js").read_bytes(), (root / "events.js").read_bytes()])
    return before + b'<script src="/remote/controller.js"></script>' + after, script


def qr_reader():
    return Path(__file__).with_name("qr.js").read_bytes()


def home(page):
    return page.replace(b"<main>", b"<main data-events hidden>", 1)


def speaker(page):
    return page.replace(b"<main>", b"<main data-speaker hidden>", 1)


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("destination", type=Path)
    out = parser.parse_args().destination / "remote"
    out.mkdir(parents=True, exist_ok=True)
    page, script = build()
    (out / "index.html").write_bytes(home(page))
    (out / "speaker.html").write_bytes(speaker(page))
    (out / "phone.html").write_bytes(page)
    (out / "controller.js").write_bytes(script)
    (out / "qr.js").write_bytes(qr_reader())
    (out / "texts").mkdir(exist_ok=True)
    for code in LANGUAGES:
        (out / "texts" / f"{code}.js").write_bytes(texts(code))
