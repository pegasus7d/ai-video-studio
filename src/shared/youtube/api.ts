/**
 * The door to YouTube (ADR 0057). Everything reads and writes through `YouTube`, so a dry run is the same code with a
 * door that writes down what it was asked instead of sending it. Plain HTTP: no SDK for a dozen calls.
 */
export type Query = Readonly<Record<string, string>>;
export interface Write {
  readonly method: "POST" | "PUT" | "DELETE"; readonly path: string; readonly query: Query; readonly body?: Record<string, unknown>;
  /** A file sent as the body, or, with `upload`, after it. */ readonly file?: string; readonly upload?: boolean;
  /** In plain words, for whoever is asked to agree. */ readonly says: string;
}
export interface YouTube {
  /** Whether what it reads is there to be read; without a sign-in nothing is. */
  readonly signedIn: boolean;
  readonly get: (path: string, query: Query) => Promise<Record<string, unknown>>;
  readonly report: (query: Query) => Promise<Record<string, unknown>>;
  readonly send: (w: Write) => Promise<Record<string, unknown>>;
}

/** What Google charges for a call; an upload is counted apart, 100 a day. */
export const COST = 50, DAILY = 10_000;

export class YouTubeError extends Error {
  constructor(readonly status: number, readonly reason: string, message: string) { super(message); this.name = "YouTubeError"; }
}

const HOST = "https://youtube.googleapis.com", REPORTS = "https://youtubeanalytics.googleapis.com/v2/reports";
export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
const HELP: Record<string, string> = {
  quotaExceeded: "today's calls to YouTube are used up; it starts again at midnight Pacific time. Run the same command tomorrow: what is done stays done",
  uploadLimitExceeded: "the channel has reached its uploads for today",
  manualSortRequired: "this playlist is not sorted by hand: in Studio, set its order to Manual once",
  youtubeSignupRequired: "this Google account has no YouTube channel",
};

async function answer(res: Response): Promise<Record<string, unknown>> {
  if (res.status === 204) return {};
  const body = await res.json().catch(() => ({})) as Record<string, unknown> & { error?: { message?: string; errors?: Array<{ reason?: string }> } };
  if (res.ok) return body;
  // Google's own words only: never the request, which carries the token.
  const reason = body.error?.errors?.[0]?.reason ?? "";
  throw new YouTubeError(res.status, reason, `YouTube said no (${res.status}${reason === "" ? "" : ` ${reason}`}): ${HELP[reason] ?? body.error?.message ?? "no reason given"}`);
}

const TRIES = 5;
/** Sends a file in one piece and, when the line drops, goes on from the byte YouTube has. */
async function uploadFile(w: Write, token: () => Promise<string>, fetcher: Fetch, wait: (ms: number) => Promise<unknown>): Promise<Record<string, unknown>> {
  const file = Bun.file(w.file!), json = JSON.stringify(w.body ?? {});
  const start = await fetcher(`${HOST}/upload${w.path}?${new URLSearchParams({ ...w.query, uploadType: "resumable" })}`, {
    method: "POST", body: json, headers: { authorization: `Bearer ${await token()}`, "content-type": "application/json; charset=UTF-8", "x-upload-content-length": String(file.size), "x-upload-content-type": "video/mp4" },
  });
  if (!start.ok) return await answer(start);
  const to = start.headers.get("location") ?? "";
  if (!/^https:\/\/[a-z0-9.-]+\.googleapis\.com\//u.test(to)) throw new Error("YouTube gave no address to upload to");
  let from = 0;
  for (let go = 0; ; go++) {
    let res: Response | undefined;
    try {
      res = await fetcher(to, { method: "PUT", body: from === 0 ? file : file.slice(from), headers: { authorization: `Bearer ${await token()}`, "content-type": "video/mp4", ...(from === 0 ? {} : { "content-range": `bytes ${from}-${file.size - 1}/${file.size}` }) } });
    } catch (err) { if (go >= TRIES) throw new Error("the upload stopped and could not go on: the connection was lost", { cause: err }); }
    if (res !== undefined && res.status !== 308 && res.status < 500) return await answer(res);
    if (go >= TRIES) throw new Error("the upload stopped: YouTube did not take the rest of the file");
    await wait(1000 * 2 ** go);
    try {
      const state = await fetcher(to, { method: "PUT", headers: { authorization: `Bearer ${await token()}`, "content-range": `bytes */${file.size}` } });
      if (state.status !== 308 && state.status < 500) return await answer(state);
      if (state.status === 308) from = Number(/-(\d+)$/u.exec(state.headers.get("range") ?? "")?.[1] ?? -1) + 1;
    } catch { /* still no connection: the next round asks again */ }
  }
}

export function httpYouTube(token: () => Promise<string>, fetcher: Fetch = fetch, wait: (ms: number) => Promise<unknown> = (ms) => Bun.sleep(ms)): YouTube {
  const auth = async () => ({ authorization: `Bearer ${await token()}` });
  return {
    signedIn: true,
    get: async (path, query) => await answer(await fetcher(`${HOST}${path}?${new URLSearchParams(query)}`, { headers: await auth() })),
    report: async (query) => await answer(await fetcher(`${REPORTS}?${new URLSearchParams(query)}`, { headers: await auth() })),
    send: async (w) => {
      if (w.upload === true) return await uploadFile(w, token, fetcher, wait);
      const raw = w.file !== undefined;
      return await answer(await fetcher(`${HOST}${raw ? "/upload" : ""}${w.path}?${new URLSearchParams(w.query)}`, {
        method: w.method, headers: { ...await auth(), "content-type": raw ? (w.file!.endsWith(".png") ? "image/png" : "image/jpeg") : "application/json" },
        ...(raw ? { body: Bun.file(w.file!) } : w.body === undefined ? {} : { body: JSON.stringify(w.body) }),
      }));
    },
  };
}

/** Nobody is signed in: nothing can be read, and nothing is ever sent. */
export const signedOut: YouTube = {
  signedIn: false,
  get: () => Promise.reject(new Error("not signed in: run `avs youtube signin`")),
  report: () => Promise.reject(new Error("not signed in: run `avs youtube signin`")),
  send: () => Promise.reject(new Error("not signed in: run `avs youtube signin`")),
};

/** The same YouTube, reading for real and writing only on paper. */
export function onPaper(real: YouTube): YouTube & { readonly writes: Write[] } {
  const writes: Write[] = [];
  return { signedIn: real.signedIn, get: real.get, report: real.report, writes, send: (w) => { writes.push(w); return Promise.resolve({ id: "(its new id)" }); } };
}

/** What a dry run prints: each call in words, then exactly as it would be sent. */
export function sayWrites(writes: ReadonlyArray<Write>, o: { full?: boolean } = {}): string {
  const cost = writes.reduce((n, w) => n + (w.upload === true ? 0 : COST), 0);
  return [...writes.map((w, i) => `${i + 1}. ${w.says}\n   ${w.method} ${w.path}?${Object.entries(w.query).map(([k, v]) => `${k}=${v}`).join("&")}${w.file === undefined ? "" : `  file ${w.file}`}`
    + (w.body === undefined || o.full === false ? "" : `\n${JSON.stringify(w.body, null, 2).replace(/^/gmu, "   ")}`)),
  ...(cost === 0 ? [] : [`${cost} of the day's ${DAILY} quota units${cost > DAILY ? `: this takes ${Math.ceil(cost / DAILY)} days, a run a day` : ""}`])].join("\n");
}

/** Every page of a list. */
export async function all(yt: YouTube, path: string, query: Query): Promise<Array<Record<string, unknown>>> {
  const out: Array<Record<string, unknown>> = [];
  for (let page: string | undefined; ;) {
    const got = await yt.get(path, { ...query, maxResults: "50", ...(page === undefined ? {} : { pageToken: page }) });
    out.push(...((got["items"] ?? []) as Array<Record<string, unknown>>));
    page = got["nextPageToken"] as string | undefined;
    if (page === undefined) return out;
  }
}
