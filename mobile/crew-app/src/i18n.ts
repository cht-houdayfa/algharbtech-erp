import ar from "./i18n/ar.json";
import en from "./i18n/en.json";
import fr from "./i18n/fr.json";

export type Lang = "ar" | "fr" | "en";
export type Dict = typeof en;
export const LANGS: Lang[] = ["ar", "fr", "en"];
export const DICTS: Record<Lang, Dict> = { ar, fr, en };
export const LANG_NAMES: Record<Lang, string> = { ar: "العربية", fr: "Français", en: "English" };

export const isLang = (value: unknown): value is Lang => value === "ar" || value === "fr" || value === "en";

/** The phone's language when it is one of ours, else Arabic. */
export function deviceLang(languages: readonly string[]): Lang {
  for (const tag of languages) {
    const base = tag.toLowerCase().split("-")[0];
    if (isLang(base)) return base;
  }
  return "ar";
}

export const fill = (text: string, values: Record<string, string | number>) =>
  text.replace(/\{(\w+)\}/g, (all, key: string) => (key in values ? String(values[key]) : all));
