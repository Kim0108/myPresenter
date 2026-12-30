import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { parseSync } from '@babel/core';
import { firstLanguage } from '../src/protocol.ts';

const root = new URL('../../../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');
const languages = JSON.parse(read('gateway/texts/languages.json'));

/** Every text of the app and the pages: t('…') and the texts chosen inside t(a ? 'x' : 'y'). */
function used() {
  const texts = new Set();
  const sources = readdirSync(new URL('apps/remote/src', root)).filter(name => /\.tsx?$/.test(name)).map(name => `apps/remote/src/${name}`);
  for (const path of [...sources, 'gateway/events.js', 'gateway/speaker.js', 'gateway/laptop.js', 'gateway/phone.html']) {
    const code = path.endsWith('.html') ? read(path).split('<script>')[1].split('</script>')[0] : read(path);
    const add = node => {
      if (node.type === 'StringLiteral') texts.add(node.value);
      else if (node.type === 'ConditionalExpression') { add(node.consequent); add(node.alternate); }
      else assert.fail(`${path}: t(${code.slice(node.start, node.end)}) hides its text from this test`);
    };
    const visit = node => {
      if (!node || typeof node !== 'object') return;
      if (node.type === 'CallExpression' && node.callee.name === 't') add(node.arguments[0]);
      for (const value of Object.values(node)) if (typeof value === 'object') [value].flat().forEach(visit);
    };
    visit(parseSync(code, { configFile: false, babelrc: false, sourceType: 'unambiguous', parserOpts: { plugins: ['typescript', ...(path.endsWith('.ts') ? [] : ['jsx'])] } }).program);
  }
  return [...texts].sort();
}

test('every language has every text of the app and the pages, with its values', () => {
  const texts = used();
  assert.ok(texts.length > 200);
  const values = text => [...text.matchAll(/\{\w+\}/g)].map(String).sort();
  for (const code of Object.keys(languages).filter(code => code !== 'en')) {
    const own = JSON.parse(read(`gateway/texts/${code}.json`));
    assert.deepEqual(Object.keys(own).sort(), texts, code);
    for (const text of texts) assert.deepEqual(values(own[text]), values(text), `${code}: ${text}`);
  }
});

test('the app starts in the first language of the phone that it has', () => {
  for (const [tags, code] of [[[], 'en'], [['de-DE', 'es-MX', 'en-US'], 'es'], [['in-ID'], 'id'], [['pt-PT'], 'pt-BR'], [['zh-Hant-HK'], 'zh-Hant'], [['zh-TW'], 'zh-Hant'], [['zh-Hans-CN'], 'zh-Hans']])
    assert.equal(firstLanguage(tags, Object.keys(languages)), code, tags.join());
});
