// Fails when ar/fr/en dictionaries do not have exactly the same keys.
import { readFileSync } from "node:fs";

const flat = (o, p = "") =>
  Object.entries(o).flatMap(([k, v]) => (v && typeof v === "object" ? flat(v, `${p}${k}.`) : [`${p}${k}`]));
const load = (l) => new Set(flat(JSON.parse(readFileSync(new URL(`../src/i18n/dictionaries/${l}.json`, import.meta.url)))));

const [base, ...others] = ["en", "ar", "fr"].map((l) => [l, load(l)]);
let ok = true;
for (const [lang, keys] of others) {
  const missing = [...base[1]].filter((k) => !keys.has(k));
  const extra = [...keys].filter((k) => !base[1].has(k));
  if (missing.length || extra.length) {
    ok = false;
    console.error(`${lang}: missing ${JSON.stringify(missing)} extra ${JSON.stringify(extra)}`);
  }
}
if (!ok) process.exit(1);
console.log(`i18n OK: ${base[1].size} keys in ar, fr, en`);
