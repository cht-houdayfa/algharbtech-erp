import type { ReactNode } from "react";
import { Badge } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries";
import { announcementFileHref, fileSize } from "@/lib/diary-files";
import { formatDateTime } from "@/lib/format";
import type { Announcement, FamilyMessage } from "@/lib/school";

/** The school's notices, newest first; `action` adds a control (e.g. delete) to a notice. */
export function AnnouncementList({ dict, locale, items, action, parent }: {
  dict: Dictionary; locale: Locale; items: Announcement[]; action?: (a: Announcement) => ReactNode; parent?: boolean;
}) {
  const k = dict.school.messages;
  if (items.length === 0) return <p className="text-sm text-ink-500">{k.noAnnouncements}</p>;
  return (
    <ul className="flex flex-col divide-y divide-sand-100">
      {items.map((a) => (
        <li key={a.id} className="py-3">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-semibold" dir="auto">{a.title}</p>
            <Badge tone={a.audience === "school" ? "brand" : "neutral"}>
              {a.audience === "school" ? k.audiences.school : <bdi>{a.target}</bdi>}
            </Badge>
          </div>
          <p className="mt-0.5 text-xs text-ink-500">
            {a.author && <>{a.author} · </>}{a.date && <bdi>{formatDateTime(a.date, locale)}</bdi>}
            {!parent && a.emailed > 0 && <> · {k.emailed.replace("{n}", String(a.emailed))}</>}
            {!parent && a.email_pending && <> · {k.emailPending}</>}
          </p>
          <p dir="auto" className="mt-1.5 whitespace-pre-line text-start text-sm">{a.body}</p>
          {a.files && a.files.length > 0 && (
            <ul className="mt-2 flex flex-wrap gap-2" aria-label={k.attachments}>
              {a.files.map((f) => (
                <li key={f.id}>
                  <a href={announcementFileHref(f.id, parent)} target="_blank" rel="noopener"
                    className="inline-flex max-w-full items-center gap-1 rounded-lg bg-sand-50 px-2.5 py-1 text-sm text-brand-700 ring-1 ring-sand-200 hover:underline">
                    📎 <bdi className="truncate">{f.name}</bdi> <bdi dir="ltr" className="text-xs text-ink-500">({fileSize(f.size, locale)})</bdi>
                  </a>
                </li>
              ))}
            </ul>
          )}
          {action?.(a)}
        </li>
      ))}
    </ul>
  );
}

/** A family's conversation with the office, oldest first; `me` is the side of the reader. */
export function MessageThread({ dict, locale, messages, me, school }: {
  dict: Dictionary; locale: Locale; messages: FamilyMessage[]; me: "school" | "family"; school: string;
}) {
  const k = dict.school.messages;
  if (messages.length === 0) return <p className="text-sm text-ink-500">{k.noMessages}</p>;
  return (
    <ol className="flex flex-col gap-3">
      {messages.map((m) => {
        const mine = m.author === me;
        return (
          <li key={m.id} className={`flex ${mine ? "justify-end" : "justify-start"}`}>
            <div className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm ${mine ? "bg-brand-600 text-white" : "bg-white ring-1 ring-sand-200"}`}>
              <p className={`mb-1 text-xs ${mine ? "text-white/80" : "text-ink-500"}`}>
                {m.author === "school" ? (me === "school" ? m.author_name || school : school) : k.family}
                {m.student_name && <> · <bdi>{m.student_name}</bdi></>}
                {m.date && <> · <bdi>{formatDateTime(m.date, locale)}</bdi></>}
              </p>
              <p dir="auto" className="whitespace-pre-line text-start">{m.body}</p>
              {mine && <p className="mt-1 text-end text-[11px] text-white/70">{m.read ? k.read : k.notRead}</p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
