"use server";

import { redirect } from "next/navigation";
import { isLocale } from "@/i18n/config";
import { companyUrl, tenantMode } from "@/lib/tenant";
import { SLUG } from "@/lib/tenant-host";

export type CompanyState = { invalid?: boolean; slug?: string };

export async function goToCompany(_prev: CompanyState, form: FormData): Promise<CompanyState> {
  const lang = String(form.get("lang") ?? "");
  const slug = String(form.get("slug") ?? "").trim().toLowerCase();
  if (!isLocale(lang) || !tenantMode() || !SLUG.test(slug)) return { invalid: true, slug };
  // No lookup here: whether a company exists is not told to visitors.
  redirect(companyUrl(slug, `/${lang}/login`));
}
