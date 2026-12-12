/**
 * A chat's address, `http://127.0.0.1:4321/#/t/<thr_id>`, and back.
 *
 * The UI's `threadFromHash` reads the same shape, but `ui/` is its own package and
 * cannot import from here — so this is the server/CLI side of one format.
 */
// ponytail: fixed host; take it from config if the studio ever serves elsewhere.
export const chatLink = (id: string): string => `http://127.0.0.1:4321/#/t/${id}`;

/** A pasted link (any host), the hash alone, or a bare `thr_…` id. */
export function threadIdFrom(arg: string): string | undefined {
  const s = arg.trim();
  return /#\/t\/([^/?#\s]+)\/?$/u.exec(s)?.[1] ?? (/^thr_\w+$/u.test(s) ? s : undefined);
}
