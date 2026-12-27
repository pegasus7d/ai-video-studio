import { useEffect, useState } from "react";
import type { SettingSchema } from "@/lib/recipe-types";

/** One setting as a form field, by its schema: a list to pick from, a tick, a number or text. A change is sent when the field is left. */
export const FIELD = "h-7 w-full rounded-md border border-border bg-card px-2 text-xs focus:outline-none focus:ring-1 focus:ring-primary";

export function Setting({ name, schema, value, onSet }: { name: string; schema: SettingSchema; value: unknown; onSet: (v: string | number | boolean) => void }) {
  const id = `setting-${name}`;
  const numeric = schema.type === "integer" || schema.type === "number";
  const [draft, setDraft] = useState(String(value ?? ""));
  useEffect(() => setDraft(String(value ?? "")), [value]);
  const commit = (): void => { if (draft !== String(value ?? "")) onSet(numeric ? Number(draft) : draft); };
  return (
    <label htmlFor={id} className="grid grid-cols-[7rem_1fr] items-center gap-2 text-xs">
      <span className="mono truncate text-muted-foreground">{name}</span>
      {schema.enum !== undefined ? (
        <select id={id} aria-label={name} className={FIELD} value={String(value ?? "")}
                onChange={(e) => onSet(numeric ? Number(e.target.value) : e.target.value)}>
          {schema.enum.map((o) => <option key={String(o)} value={String(o)}>{String(o)}</option>)}
        </select>
      ) : schema.type === "boolean" ? (
        <input id={id} aria-label={name} type="checkbox" checked={value === true} onChange={(e) => onSet(e.target.checked)} />
      ) : (
        <input id={id} aria-label={name} className={FIELD} type={numeric ? "number" : "text"} value={draft}
               min={schema.minimum} max={schema.maximum}
               onChange={(e) => setDraft(e.target.value)} onBlur={commit}
               onKeyDown={(e) => { if (e.key === "Enter") commit(); }} />
      )}
    </label>
  );
}
