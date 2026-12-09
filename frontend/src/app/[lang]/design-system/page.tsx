import { Shell } from "@/components/shell";
import { Badge, Button, Card, Field, inputClass } from "@/components/ui";
import { getDictionary, getLocale } from "@/i18n/dictionaries";

const swatches = [
  { key: "brand", shades: ["bg-brand-50", "bg-brand-100", "bg-brand-500", "bg-brand-600", "bg-brand-700", "bg-brand-900"] },
  { key: "accent", shades: ["bg-accent-100", "bg-accent-500", "bg-accent-700"] },
  { key: "sand", shades: ["bg-sand-50", "bg-sand-100", "bg-sand-200", "bg-sand-400"] },
  { key: "ink", shades: ["bg-ink-500", "bg-ink-700", "bg-ink-900"] },
  { key: "success", shades: ["bg-success-100", "bg-success-700"] },
  { key: "warning", shades: ["bg-warning-100", "bg-warning-700"] },
  { key: "danger", shades: ["bg-danger-100", "bg-danger-700"] },
] as const;

export default async function DesignSystemPage() {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  const t = dict.ds;
  return (
    <Shell locale={locale} dict={dict} active="designSystem" path="/design-system">
      <h1 className="text-2xl font-bold">{t.title}</h1>
      <p className="mt-1 mb-6 text-ink-500">{t.intro}</p>
      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <h2 className="mb-4 font-semibold">{t.colors}</h2>
          <div className="flex flex-col gap-3">
            {swatches.map((s) => (
              <div key={s.key} className="flex items-center gap-3">
                <span className="w-28 text-sm text-ink-700">{t.colorNames[s.key]}</span>
                <div className="flex gap-1.5">
                  {s.shades.map((c) => <span key={c} title={c.replace("bg-", "")} className={`size-9 rounded-lg ring-1 ring-black/5 ${c}`} />)}
                </div>
              </div>
            ))}
          </div>
        </Card>
        <Card>
          <h2 className="mb-4 font-semibold">{t.typography}</h2>
          <p className="text-3xl font-bold">{dict.app.name}</p>
          <p className="mt-2 text-xl font-semibold">{dict.app.tagline}</p>
          <p className="mt-2 text-base">{t.sample}</p>
          <p className="mt-2 text-sm text-ink-500">IBM Plex Sans Arabic — 400 · 500 · 600 · 700</p>
        </Card>
        <Card>
          <h2 className="mb-4 font-semibold">{t.buttons}</h2>
          <div className="flex flex-wrap gap-3">
            <Button>{t.primary}</Button>
            <Button variant="secondary">{t.secondary}</Button>
            <Button variant="ghost">{t.ghost}</Button>
            <Button variant="danger">{t.danger}</Button>
          </div>
          <h2 className="mt-6 mb-4 font-semibold">{t.badges}</h2>
          <div className="flex flex-wrap gap-2">
            <Badge tone="success">{dict.dashboard.statuses.paid}</Badge>
            <Badge tone="brand">{dict.dashboard.statuses.sent}</Badge>
            <Badge tone="neutral">{dict.dashboard.statuses.draft}</Badge>
            <Badge tone="danger">{dict.dashboard.statuses.overdue}</Badge>
            <Badge tone="warning">{dict.dashboard.obligations.statuses.todo}</Badge>
          </div>
        </Card>
        <Card>
          <h2 className="mb-4 font-semibold">{t.inputs}</h2>
          <div className="flex flex-col gap-4">
            <Field label={t.label} help={t.help}><input className={inputClass} placeholder={t.placeholder} /></Field>
            <Field label={dict.invoice.ice} error={dict.invoice.iceInvalid}>
              <input className={inputClass} dir="ltr" defaultValue="12345" aria-invalid />
            </Field>
          </div>
        </Card>
      </div>
    </Shell>
  );
}
