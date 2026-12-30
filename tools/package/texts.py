"""Newer translations for the versions that churches have installed.

A translator corrects a text on GitHub, and the churches read it without a new version. The app asks for
https://mypresenter.app/texts/<list>/<language>.json: <list> is the checksum of the English texts of its version, and
each text has its place in that list as its number (ui/tool/gen_texts.dart, ui/lib/l10n/newer_texts.dart).

A text goes along only when its English is the same now as in that version, and when it names the same values.
publish_stable.py calls write() for each release and each publication of the site. To look at the files:
  python3 -B tools/package/texts.py <new folder>
"""
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys

ARB = 'ui/lib/l10n/'
FIRST = (0, 4, 39)  # The first version that asks.


def number(tag):
    match = re.fullmatch(r'v(\d+)\.(\d+)\.(\d+)', tag)
    return tuple(map(int, match.groups())) if match else (0,)


def values(text):
    """The names in braces. A brace right after a letter or a digit opens a choice of a plural: other{slides}."""
    return set(re.findall(r'(?<![A-Za-z0-9_])\{(\w+)\s*[,}]', text))


def newer(english, released, now_english, now):
    """The texts of one language that differ from a released version, by their place in its list."""
    names = [name for name in english if not name.startswith('@')]
    return {str(i): now[name] for i, name in enumerate(names)
            if name in now and now[name] != released.get(name) and now_english.get(name) == english[name]
            and values(now[name]) <= values(english[name])}


def write(repo, public, commits=()):
    """One file for each released list of texts and each language, also when nothing changed: then it is empty."""
    def git(*args):
        return subprocess.check_output(['git', '-C', repo, *args])

    def texts(raw):
        return json.loads(raw.decode())

    here = {path.stem.removeprefix('app_'): texts(path.read_bytes()) for path in sorted((Path(repo) / ARB).glob('app_*.arb'))}
    files = {}
    tags = sorted((t for t in git('tag', '--list', 'v*').decode().split() if number(t) >= FIRST), key=number)
    for commit in [*tags, *commits]:
        raw = git('show', f'{commit}:{ARB}app_en.arb')
        released = git('ls-tree', '--name-only', commit, ARB).decode().split()
        for code, now in here.items():
            if code in ('en', 'zh') or f'{ARB}app_{code}.arb' not in released:
                continue  # A new language needs a new version: only that one offers it.
            old = texts(git('show', f'{commit}:{ARB}app_{code}.arb'))
            key = hashlib.sha256(raw).hexdigest()[:12], code.replace('_', '-')
            files.setdefault(key, {}).update(newer(texts(raw), old, here['en'], now))
    for (which, language), found in files.items():
        path = Path(public) / 'texts' / which / f'{language}.json'
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps({'id': which, 'texts': found}, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
    return {f'{which}/{language}': len(found) for (which, language), found in files.items()}


if __name__ == '__main__':
    root = Path(__file__).resolve().parents[2]
    print(write(root, Path(sys.argv[1]), sys.argv[2:] or ['HEAD']))
