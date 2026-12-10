import { Shell } from "@/components/shell";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import { ProjectForm } from "./project-form";

export default async function NewProjectPage() {
  const [dict, locale] = await Promise.all([getDictionary(), getLocale()]);
  return (
    <Shell locale={locale} dict={dict} active="projects" path="/projects">
      <h1 className="mb-6 text-2xl font-bold">{dict.projects.newProject}</h1>
      <ProjectForm t={dict.projects} locale={locale} />
    </Shell>
  );
}
