#!/usr/bin/env node
// Makes ui/assets/bibles/catalog.json: the free Bibles of eBible.org that the app offers for download.
//
//   node tools/bibles/catalog.mjs <folder>
//
// <folder> holds `translations.csv` (https://ebible.org/Scriptures/translations.csv) and `zips/<id>.zip`
// (https://ebible.org/Scriptures/<id>_usfm.zip). Only translations that everybody may pass on are used. Our own reader
// opens every zip: what it cannot read, or what is not clean, stays out, and the script says why.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const folder = process.argv[2];
const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
if (!folder) { console.error('usage: catalog.mjs <folder with translations.csv and zips/>'); process.exit(2); }

function csv(text) {
  const rows = [[]]; let cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c; }
    else if (c === '"') quoted = true;
    else if (c === ',') { rows.at(-1).push(cell); cell = ''; }
    else if (c === '\n') { rows.at(-1).push(cell.replace(/\r$/, '')); cell = ''; rows.push([]); }
    else cell += c;
  }
  const [head, ...rest] = rows.filter((r) => r.length > 1);
  return rest.map((r) => Object.fromEntries(head.map((h, i) => [h.replace(/^\uFEFF/, ''), (r[i] ?? '').trim()])));
}

const LICENCES = {
  'Public Domain': 'pd', 'Creative Commons Attribution': 'by', 'Creative Commons Attribution Share Alike': 'by-sa',
  'Creative Commons Attribution No Derivatives': 'by-nd', 'Creative Commons Attribution Non-Commercial': 'by-nc',
  'Creative Commons Attribution Non-Commercial Share Alike': 'by-nc-sa', 'Creative Commons Attribution Non-Commercial No Derivatives': 'by-nc-nd',
};
// Short names that a church can already have
const TAKEN = new Set(['KJV', 'CUVS', 'CUVT', 'TB', 'TB2', 'BIMK', 'NIV', 'ESV', 'NKJV', 'NASB', 'NLT', 'CSB']);

const all = csv(readFileSync(join(folder, 'translations.csv'), 'utf8'))
  .filter((r) => r.Redistributable === 'True' && r.downloadable === 'True' && r.license !== 'All Rights Reserved' && /^[A-Za-z0-9_-]{2,40}$/.test(r.translationId));
const zip = (r) => join(folder, 'zips', `${r.translationId}.zip`);
const here = all.filter((r) => existsSync(zip(r)));
const reader = join(process.env.CARGO_TARGET_DIR ?? join(root, 'engine/target'), 'release/bible_import');
const looks = new Map();
for (let i = 0; i < here.length; i += 200) {
  const out = execFileSync(reader, ['--look', ...here.slice(i, i + 200).map(zip)], { encoding: 'utf8', maxBuffer: 1 << 28 });
  for (const line of out.split('\n').filter(Boolean)) { const l = JSON.parse(line); looks.set(l.file, l); }
}

const left = [];
const canonical = (code) => { try { return Intl.getCanonicalLocales(code)[0]; } catch { return code; } };
const called = (code) => { const n = new Intl.DisplayNames(['id'], { type: 'language', fallback: 'none' }).of(canonical(code)); return n ?? ''; };
const languages = new Map();
const shorts = new Set(TAKEN);
// A whole Bible gets the good short name before a part of one
const size = (r) => looks.get(zip(r))?.books?.length ?? 0;
for (const r of here.sort((a, b) => size(b) - size(a) || (a.translationId < b.translationId ? -1 : 1))) {
  const l = looks.get(zip(r));
  const why = !l ? 'no answer' : l.error ?? (l.odd.length ? `marks in the text: ${l.odd[0].slice(0, 80)}` : l.verses < 60 ? `only ${l.verses} verses` : l.empty > l.verses / 4 ? `${l.empty} empty verses` : '');
  if (why) { left.push(`${r.translationId}: ${why}`); continue; }
  const id = r.translationId, own = id.toLowerCase().startsWith(r.languageCode) ? id.slice(r.languageCode.length) : id;
  const letters = (s) => s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
  // "New Arabic Version (NAV)" says its own short name
  const said = `${r.title} ${r.shortTitle} ${r.description}`.match(/\(([A-Z][A-Z0-9]{1,7})\)/)?.[1] ?? '';
  const short = [said, letters(own), letters(id), letters(id) + '2'].find((s) => s.length > 1 && !shorts.has(s));
  if (!short) { left.push(`${id}: no short name`); continue; }
  shorts.add(short);
  const code = r.languageCode;
  if (!languages.has(code)) languages.set(code, { code: l.language || code, name: r.languageName, en: r.languageNameInEnglish.replace(/, Standard$/, ''), id: called(code), bibles: [] });
  // A name in another script says nothing to an operator who does not read it, so its English name goes with it.
  const latin = (s) => /\p{Script=Latin}/u.test(s) && s.match(/\p{Script=Latin}/gu).length * 2 > (s.match(/\p{L}/gu) ?? []).length;
  const english = !latin(r.title) && latin(r.shortTitle) ? r.shortTitle.replace(/\s+/g, ' ').trim() : '';
  languages.get(code).bibles.push({
    id, short, name: r.title.replace(/\s+/g, ' '), ...(english ? { en: english } : {}), books: l.books.length, ...(l.books.length < 66 && l.books.length >= 27 && [...Array(27)].every((_, i) => l.books.includes(40 + i)) ? { nt: true } : {}),
    kb: Math.round(statSync(zip(r)).size / 1024), licence: LICENCES[r.license] ?? 'other', ...(l.greek ? { greek: true } : {}),
  });
}
const list = [...languages.values()].map((l) => ({ ...l, id: l.id && l.id !== l.en ? l.id : undefined })).sort((a, b) => a.en.localeCompare(b.en, 'en'));
const file = join(root, 'ui/assets/bibles/catalog.json');
writeFileSync(file, `{"source":"eBible.org","languages":[\n${list.map((l) => JSON.stringify(l)).join(',\n')}\n]}\n`);
console.log(`${list.reduce((n, l) => n + l.bibles.length, 0)} Bibles in ${list.length} languages, ${Math.round(statSync(file).size / 1024)} KB. Not here yet: ${all.length - here.length}. Left out: ${left.length}`);
for (const l of left) console.log('  ' + l);
