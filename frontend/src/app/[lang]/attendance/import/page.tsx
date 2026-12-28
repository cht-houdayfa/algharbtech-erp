import { Card } from "@/components/ui";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import { getSetup } from "@/lib/attendance";
import { ImportForm } from "../forms";
import { AttendancePage } from "../guard";

export default async function AttendanceImportPage() {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const t = dict.attendance;
  return (
    <AttendancePage dict={dict} locale={locale} tab="import" path="/attendance/import"
      load={(key) => getSetup(key, locale)}
      render={({ features }) => (
        <Card>
          {features.devices ? (
            <>
              <p className="mb-4 text-sm text-ink-500">{t.import.help}</p>
              <pre dir="ltr" className="mb-4 w-fit rounded-xl bg-sand-100 p-3 text-xs">{"AC-No.;Time;State\n12;28/12/2026 08:31;C/In\n12;28/12/2026 17:35;C/Out"}</pre>
              <ImportForm t={t} locale={locale} />
            </>
          ) : <p className="text-sm text-warning-700">{t.notSubscribed}</p>}
        </Card>
      )} />
  );
}
