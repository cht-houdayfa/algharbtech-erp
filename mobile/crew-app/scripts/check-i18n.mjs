// The three languages must have the same keys (and the same {placeholders}).
import { readFileSync } from "node:fs";

const load = (lang) => JSON.parse(readFileSync(new URL(`../src/i18n/${lang}.json`, import.meta.url), "utf8"));
const flat = (obj, prefix = "") =>
  Object.entries(obj).flatMap(([k, v]) => (typeof v === "object" ? flat(v, `${prefix}${k}.`) : [[`${prefix}${k}`, v]]));
const langs = ["ar", "fr", "en"];
const maps = Object.fromEntries(langs.map((l) => [l, new Map(flat(load(l)))]));
const holes = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");
let bad = 0;
for (const key of new Set(langs.flatMap((l) => [...maps[l].keys()]))) {
  const values = langs.map((l) => maps[l].get(key));
  if (values.some((v) => typeof v !== "string" || !v.trim())) { console.error(`missing or empty: ${key}`); bad++; continue; }
  if (new Set(values.map(holes)).size > 1) { console.error(`placeholders differ: ${key}`); bad++; }
}
if (bad) process.exit(1);
console.log(`i18n OK: ${maps.ar.size} keys in ar, fr, en`);
