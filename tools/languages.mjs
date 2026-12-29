#!/usr/bin/env node
// Writes the languages of contracts/myplan/languages.json into every client. The Rust side reads that file itself.
//   node tools/languages.mjs           write
//   node tools/languages.mjs --check   fail when a client is behind the list
import { readFileSync, writeFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const check = process.argv.includes('--check');
const { languages, scripts } = JSON.parse(readFileSync(new URL('contracts/myplan/languages.json', root), 'utf8'));
const behind = [];

function put(path, make) {
  const file = new URL(path, root);
  let before = '';
  try { before = readFileSync(file, 'utf8'); } catch { /* a new file */ }
  const after = make(before);
  if (after === before) return;
  behind.push(path);
  if (!check) writeFileSync(file, after);
}

/** Both names of a language and the other ones, in small letters: somebody who types "spanish" finds Spanyol. */
const names = (l) => [...new Set([l.en, l.id, l.also ?? ''].join(' ').replace(/[()]/g, '').toLowerCase().split(' '))].filter(Boolean).join(' ');

/** Items in lines of at most `width` characters. */
function wrap(items, indent, width) {
  const lines = [];
  for (const item of items) {
    const last = lines.at(-1);
    if (last !== undefined && last.length + item.length + 2 <= width) lines[lines.length - 1] = `${last} ${item},`;
    else lines.push(`${indent}${item},`);
  }
  return lines.join('\n');
}

function swap(text, pattern, value, path) {
  if (!pattern.test(text)) throw new Error(`${path}: the place for the languages is gone`);
  return text.replace(pattern, () => value);
}

const head = 'Made by tools/languages.mjs from contracts/myplan/languages.json. Do not edit.';
const recognised = [...languages.filter((l) => (l.words || l.own) && !l.letters), ...scripts.map((code) => languages.find((l) => l.code === code))];

put('ui/lib/edit/song_languages.g.dart', () => `// ${head}
// dart format off

/// The code of a language, and the booth protocol that first knew it.
const songLanguageProtocols = {
${wrap(languages.map((l, i) => `'${l.code}': ${l.protocol ?? (i < 3 ? 0 : 91)}`), '  ', 118)}
};

/// Every name that people use for a language, in small letters.
const songLanguageAliases = {
${wrap(languages.map((l) => `'${l.code}': ${JSON.stringify(names(l))}`), '  ', 118)}
};

/// What shows a language: its script, letters that only this one has, and everyday words.
const songLanguageSigns = [
${recognised.map((l) => `  (${[l.code, l.letters, l.own, l.words].map((v) => JSON.stringify(v ?? '')).join(', ')}),`).join('\n')}
];
`);

put('apps/myplan/src/features/library/song-languages.ts', () => `// ${head}
import type { Language } from "@/services/api/routes";

// biome-ignore format: a table
export const languageNames: Record<Language, string> = {
${wrap(languages.map((l) => `${l.code}: ${JSON.stringify(l.en)}`), '  ', 118)}
};
/** The booth protocol that first knew a language. */
// biome-ignore format: a table
export const languageProtocols: Record<Language, number> = {
${wrap(languages.map((l, i) => `${l.code}: ${l.protocol ?? (i < 3 ? 0 : 91)}`), '  ', 118)}
};
/** Every name that people use for a language, in small letters. */
// biome-ignore format: a table
export const languageAliases: Record<Language, string> = {
${wrap(languages.map((l) => `${l.code}: ${JSON.stringify(names(l))}`), '  ', 118)}
};
/** What shows a language: its script, letters that only this one has, and everyday words. */
// biome-ignore format: a table
export const languageSigns: [Language, string, string, string][] = [
${recognised.map((l) => `  ${JSON.stringify([l.code, l.letters ?? '', l.own ?? '', l.words ?? '']).replaceAll('","', '", "')},`).join('\n')}
];
`);

put('gateway/plan_languages.py', (text) => {
  const table = `LANGUAGES = {\n${wrap(languages.map((l) => `${JSON.stringify(l.code)}: "${l.en}"`), '    ', 105)}\n}\n`;
  const newer = `# The booth protocol of the languages that came after protocol 91.\nNEWER = {\n${wrap(languages.filter((l) => l.protocol).map((l) => `${JSON.stringify(l.code)}: ${l.protocol}`), '    ', 105)}\n}\n`;
  return swap(text, /LANGUAGES = \{[^}]*\}\n(?:# The booth protocol of[^\n]*\nNEWER = \{[^}]*\}\n)?/, table + newer, 'plan_languages.py');
});

for (const [file, key] of [['app_en.arb', 'en'], ['app_id.arb', 'id']])
  put(`ui/lib/l10n/${file}`, (text) => swap(text, /"songLanguage": "\{code, select, .*\}"/,
    `"songLanguage": "{code, select, ${languages.map((l) => `${l.code}{${l[key]}}`).join(' ')} other{{code}}}"`, file));

put('contracts/myplan/openapi.yaml', (text) => {
  const codes = languages.map((l) => (l.code === 'no' ? "'no'" : l.code));
  const rows = (indent) => wrap(codes, indent, 118).replace(/,$/, '');
  return swap(text, /(Language:\n {6}description:)[^\n]*\n {6}anyOf:\n {8}- enum: \[[^\]]*\]/,
    `Language:\n      description: The languages of languages.json. A code other than en, id and zh needs booth protocol 91, or the newer one that languages.json names. The name of any other language needs 93.\n      anyOf:\n        - enum: [\n${rows('            ')}]`, 'openapi.yaml');
});

put('apps/myplan/src/i18n/id.json', (text) => {
  const known = JSON.parse(text);
  const extra = languages.filter((l) => !(l.en in known));
  for (const l of languages) if (l.en in known && known[l.en] !== l.id) throw new Error(`id.json: "${l.en}" has another meaning`);
  return extra.length ? text.replace(/( {2}"Zulu": "Zulu",\n)/, (z) => z + extra.map((l) => `  ${JSON.stringify(l.en)}: ${JSON.stringify(l.id)},\n`).join('')) : text;
});

if (!behind.length) console.log(`${languages.length} languages, every client has them`);
else if (check) { console.error(`Run node tools/languages.mjs. Behind the list: ${behind.join(', ')}`); process.exit(1); }
else console.log(`${languages.length} languages, wrote ${behind.join(', ')}`);
