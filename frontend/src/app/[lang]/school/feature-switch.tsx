import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { saveFeature } from "./actions";

/** Whether the school uses an optional teaching feature; the director turns it on or off. Off hides it from teachers
 * and families and keeps what was recorded. */
export function FeatureSwitch({ t, locale, feature, on, manager }: {
  t: Dictionary["school"]["features"]; locale: Locale; feature: "observations" | "competencies"; on: boolean; manager: boolean;
}) {
  return (
    <div className={`mb-5 flex flex-wrap items-center gap-3 rounded-xl px-4 py-3 text-sm ${on ? "bg-success-100 text-success-700" : "bg-sand-100 text-ink-700"}`}>
      <span className="flex-1">{on ? t.on : t.off}</span>
      {manager && (
        <form action={saveFeature}>
          <input type="hidden" name="lang" value={locale} />
          <input type="hidden" name="feature" value={feature} />
          <input type="hidden" name="on" value={on ? "0" : "1"} />
          <button className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${on ? "bg-white text-ink-700 ring-1 ring-sand-200 hover:bg-sand-100" : "bg-brand-600 text-white hover:bg-brand-700"}`}>
            {on ? t.turnOff : t.turnOn}
          </button>
        </form>
      )}
    </div>
  );
}
