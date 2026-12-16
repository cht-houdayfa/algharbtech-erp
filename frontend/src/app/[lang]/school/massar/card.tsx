import { Card } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import type { ExamChoice } from "@/lib/school";
import { MassarFill } from "./massar-fill";

/** The term a day belongs to: the first runs from the start of the year to the end of January. */
function currentTerm(): "1" | "2" {
  const m = new Date().getMonth() + 1;
  return m >= 8 || m === 1 ? "1" : "2";
}

export function MassarCard({ dict, locale, choices }: { dict: Dictionary; locale: Locale; choices: ExamChoice[] }) {
  const t = dict.school;
  if (choices.length === 0) return <Card><p className="text-sm text-ink-500">{t.exams.noChoices}</p></Card>;
  return (
    <Card className="max-w-3xl">
      <MassarFill t={t} locale={locale} choices={choices} term={currentTerm()} />
    </Card>
  );
}
