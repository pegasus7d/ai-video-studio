import { useEffect, useState } from "react";
import type { SettingSchema } from "@/lib/recipe-types";

/** One setting as a form field, by its schema: a list to pick from, a tick, a number or text. A change is sent when the field is left. */
export const FIELD = "h-7 w-full rounded-md border border-border bg-card px-2 text-xs focus:outline-none focus:ring-1 focus:ring-primary";

export function Setting({ name, label = name, help, schema, value, onSet }: {
  name: string; schema: SettingSchema; value: unknown; onSet: (v: string | number | boolean) => void;
  /** The setting in a person's words, and one line about it. Without them the key is all there is to show. */
  label?: string | undefined; help?: string | undefined;
}) {
  const id = `setting-${name}`;
  const numeric = schema.type === "integer" || schema.type === "number";
  const [draft, setDraft] = useState(String(value ?? ""));
  useEffect(() => setDraft(String(value ?? "")), [value]);
  const commit = (): void => { if (draft !== String(value ?? "")) onSet(numeric ? Number(draft) : draft); };
  return (
    <label htmlFor={id} className="grid grid-cols-[8.5rem_1fr] items-center gap-x-2 text-xs">
      <span className="text-foreground/90">{label}</span>
      {schema.enum !== undefined ? (
        <select id={id} aria-label={label} className={FIELD} value={String(value ?? "")}
                onChange={(e) => onSet(numeric ? Number(e.target.value) : e.target.value)}>
          {schema.enum.map((o) => <option key={String(o)} value={String(o)}>{String(o)}</option>)}
        </select>
      ) : schema.type === "boolean" ? (
        <input id={id} aria-label={label} type="checkbox" checked={value === true} onChange={(e) => onSet(e.target.checked)} />
      ) : (
        <input id={id} aria-label={label} className={FIELD} type={numeric ? "number" : "text"} value={draft}
               min={schema.minimum} max={schema.maximum}
               onChange={(e) => setDraft(e.target.value)} onBlur={commit}
               onKeyDown={(e) => { if (e.key === "Enter") commit(); }} />
      )}
      {help !== undefined && help !== "" && <span className="col-span-2 mt-0.5 text-[11px] leading-snug text-muted-foreground">{help}</span>}
    </label>
  );
}
