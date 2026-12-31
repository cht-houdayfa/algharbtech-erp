import Link from "next/link";

export function Pagination({ page, pages, href, previous, next, label }: {
  page: number; pages: number; href: (page: number) => string; previous: string; next: string; label: string;
}) {
  if (pages <= 1) return null;
  const cls = "rounded-xl px-4 py-2 font-semibold ring-1 ring-sand-200";
  const link = (to: number, text: string, on: boolean) => on
    ? <Link href={href(to)} className={`${cls} hover:bg-sand-100`}>{text}</Link>
    : <span className={`${cls} opacity-40`}>{text}</span>;
  return (
    <nav className="mt-4 flex items-center justify-between gap-2 text-sm">
      {link(page - 1, previous, page > 1)}
      <span className="text-ink-500">{label.replace("{page}", String(page)).replace("{pages}", String(pages))}</span>
      {link(page + 1, next, page < pages)}
    </nav>
  );
}
