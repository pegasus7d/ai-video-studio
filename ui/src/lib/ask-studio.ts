/** One question to the studio; its refusal comes back as an error in its own words. */
export async function askStudio<T>(path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/${path}`, body === undefined ? undefined : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  } catch { throw new Error("The studio did not answer. Is it still running?"); }
  const out = await res.json().catch(() => ({})) as T & { error?: string };
  if (!res.ok) throw new Error(out.error ?? "That was not done.");
  return out;
}
export const why = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** Seconds as 4:32, with tenths when there are any; and back, or nothing when it is not a time. */
export function sayTime(s: number): string {
  const t = Math.round(s * 10), rest = t % 600;
  return `${Math.floor(t / 600)}:${String(Math.floor(rest / 10)).padStart(2, "0")}${rest % 10 === 0 ? "" : `.${rest % 10}`}`;
}
export function readTime(text: string): number | undefined {
  const m = /^(?:(\d+):)?(\d+(?:\.\d+)?)$/u.exec(text.trim());
  return m === null ? undefined : Number(m[1] ?? 0) * 60 + Number(m[2]);
}
