"use client";

import { useRef, useState } from "react";
import { inputClass } from "@/components/ui";
import type { Locale } from "@/i18n/config";
import { findPeople } from "./actions";

type Person = { id: number; name: string; job?: string };

/** Choosing one person among hundreds: type part of the name. The form receives their id as manager_id. */
export function ManagerPicker({ locale, employeeId, label, nobody, initial }: {
  locale: Locale; employeeId: number; label: string; nobody: string; initial: Person | null;
}) {
  const [chosen, setChosen] = useState<Person | null>(initial);
  const [text, setText] = useState(initial?.name ?? "");
  const [people, setPeople] = useState<Person[] | null>(null);
  const wait = useRef<ReturnType<typeof setTimeout>>(undefined);
  const asked = useRef(0);

  const search = (q: string) => {
    clearTimeout(wait.current);
    wait.current = setTimeout(async () => {
      const turn = ++asked.current;
      const found = await findPeople(locale, q, employeeId);
      if (turn === asked.current) setPeople(found);
    }, 250);
  };
  const choose = (person: Person | null) => {
    clearTimeout(wait.current);
    asked.current++;
    setChosen(person);
    setText(person?.name ?? "");
    setPeople(null);
  };

  return (
    // Leaving the field without choosing keeps the manager there was; emptying it removes them.
    <div className="relative flex flex-col gap-1 text-sm" onBlur={(ev) => {
      if (!ev.currentTarget.contains(ev.relatedTarget)) choose(text.trim() ? chosen : null);
    }}>
      <label className="flex flex-col gap-1">
        <span>{label}</span>
        <input type="search" value={text} placeholder={nobody} autoComplete="off" className={inputClass}
          onFocus={(ev) => { ev.currentTarget.select(); search(""); }}
          onChange={(ev) => { setText(ev.target.value); search(ev.target.value); }}
          onKeyDown={(ev) => {
            if (ev.key === "Escape") choose(chosen);
            if (ev.key !== "Enter" || !people) return;
            ev.preventDefault();
            choose(text.trim() ? people[0] ?? chosen : null);
          }} />
      </label>
      <input type="hidden" name="manager_id" value={text.trim() ? chosen?.id ?? "" : ""} />
      {people && (
        <ul className="absolute top-full z-20 mt-1 max-h-60 w-full overflow-y-auto rounded-xl bg-white p-1 shadow-lg ring-1 ring-sand-200">
          <li><button type="button" className="w-full rounded-lg px-3 py-2 text-start text-ink-500 hover:bg-sand-100" onClick={() => choose(null)}>{nobody}</button></li>
          {people.map((p) => (
            <li key={p.id}>
              <button type="button" className="w-full rounded-lg px-3 py-2 text-start hover:bg-sand-100" onClick={() => choose(p)}>
                <bdi>{p.name}</bdi> {p.job && <bdi className="text-xs text-ink-500">{p.job}</bdi>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
