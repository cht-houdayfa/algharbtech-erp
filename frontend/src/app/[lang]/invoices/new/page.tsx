import { Shell } from "@/components/shell";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import { InvoiceForm } from "./invoice-form";

export default async function NewInvoicePage() {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="invoices" path="/invoices/new">
      <h1 className="mb-6 text-2xl font-bold">{dict.invoice.title}</h1>
      <InvoiceForm t={dict.invoice} locale={locale} />
    </Shell>
  );
}
