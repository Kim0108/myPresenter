import { globSync, readFileSync } from "node:fs";
import { parseSync } from "@babel/core";

// Every language of the app is complete, or it does not stand in its list.
const languages = [...readFileSync("src/i18n/languages.ts", "utf8").matchAll(/code: "([\w-]+)"/g)]
  .map((m) => m[1])
  .filter((code) => code !== "en");
const catalogs = Object.fromEntries(
  languages.map((code) => [code, JSON.parse(readFileSync(`src/i18n/${code}.json`, "utf8"))]),
);
const variables = (s) =>
  [...s.matchAll(/{{\s*([\w.-]+)\s*}}/g)]
    .map((m) => m[1])
    .sort()
    .join(",");
const keys = new Set();
function collect(node) {
  if (node?.type === "StringLiteral" && node.value.trim()) keys.add(node.value);
  if (node?.type === "ConditionalExpression") {
    collect(node.consequent);
    collect(node.alternate);
  }
}
function scan(node) {
  if (!node || typeof node !== "object") return;
  if (node.type === "CallExpression" && node.callee.name === "t") collect(node.arguments[0]);
  if (node.type === "ObjectProperty" && ["hint", "label"].includes(node.key.name)) collect(node.value);
  if (
    node.type === "VariableDeclarator" &&
    ["status", "stages", "itemLabels", "common"].includes(node.id.name)
  ) {
    for (const prop of node.init?.properties ?? []) collect(prop.value);
  }
  for (const child of Object.values(node)) scan(child);
}
for (const path of globSync("src/**/*.{ts,tsx}")) {
  // A single screen tree is compiled for Web, iOS and Android.
  if (!path.startsWith("src/platform/") && /\.(web|native|ios|android)\.[jt]sx?$/.test(path))
    throw Error(`Keep device adapters in src/platform. Use shared sources for ${path}.`);
  if (path.endsWith(".test.tsx") || path.endsWith(".test.ts") || path.endsWith("contract.ts")) continue;
  const tree = parseSync(readFileSync(path, "utf8"), {
    configFile: false,
    babelrc: false,
    parserOpts: { plugins: ["typescript", "jsx"] },
  });
  if (
    /^src\/(app|features)\//.test(path) &&
    tree.program.body.some(
      (node) =>
        node.type === "ImportDeclaration" &&
        node.source.value === "react-native" &&
        node.specifiers.some((s) => s.imported?.name === "Platform"),
    )
  )
    throw Error(`Keep device capabilities in src/platform and layouts adaptive in ${path}.`);
  scan(tree.program);
}
const count = Object.keys(catalogs.id).length;
for (const [code, catalog] of Object.entries(catalogs)) {
  for (const key of keys) {
    if (["ID", "EN", "中文"].includes(key)) continue;
    if (!catalog[key]?.trim()) throw new Error(`Missing ${code} translation for ${key}`);
  }
  for (const [key, translated] of Object.entries(catalog)) {
    if (!translated.trim() || variables(key) !== variables(translated))
      throw new Error(`Check interpolation in ${key} (${code})`);
  }
  // Texts that a person may not see in every run, such as the errors of the server, count too.
  if (Object.keys(catalog).length !== count)
    throw new Error(`${code}.json has ${Object.keys(catalog).length} texts and id.json has ${count}`);
}
console.log(`Validated ${keys.size} UI messages in ${languages.length + 1} languages, ${count} texts each.`);
