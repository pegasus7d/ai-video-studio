import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import type { Fetch } from "@shared/youtube/api.ts";

/**
 * Signing in to YouTube (ADR 0057): the owner says yes on Google's own page, in their browser; Google sends a code back to
 * this Mac, and it is changed for a key kept in `~/.config/avs/`, readable by them alone. No key is printed, logged, put
 * in an error or given to the page.
 */
const AUTH = "https://accounts.google.com/o/oauth2/v2/auth", TOKEN = "https://oauth2.googleapis.com/token", REVOKE = "https://oauth2.googleapis.com/revoke";
export const SCOPES = ["https://www.googleapis.com/auth/youtube", "https://www.googleapis.com/auth/yt-analytics.readonly"];
export const configDir = (): string => process.env["AVS_CONFIG"] ?? join(homedir(), ".config", "avs");
const clientFile = (dir: string): string => join(dir, "youtube-client.json"), keyFile = (dir: string): string => join(dir, "youtube-key.json");

/** The file Google gives for a "Desktop app" client. */
const Client = z.object({ installed: z.object({ client_id: z.string().min(1), client_secret: z.string().optional() }) });
const Key = z.object({ refresh: z.string().min(1), access: z.string().min(1), until: z.number() });
type Key = z.infer<typeof Key>;
const Given = z.object({ access_token: z.string().min(1), expires_in: z.number(), refresh_token: z.string().optional() });

const read = <T>(schema: z.ZodType<T>, file: string): T | undefined => {
  if (!existsSync(file)) return undefined;
  // Neither the file's text nor zod's account of it: both can hold a key.
  try { return schema.parse(JSON.parse(readFileSync(file, "utf8"))); } catch { throw new Error(`${file} cannot be read as what it should be: make it again`); }
};
function keep(dir: string, key: Key): void {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  writeFileSync(`${keyFile(dir)}.new`, JSON.stringify(key), { mode: 0o600 });
  chmodSync(`${keyFile(dir)}.new`, 0o600);
  renameSync(`${keyFile(dir)}.new`, keyFile(dir));
}

export type SignInState = "no-client" | "signed-out" | "signed-in";
export const signInState = (dir = configDir()): SignInState => (existsSync(keyFile(dir)) ? "signed-in" : existsSync(clientFile(dir)) ? "signed-out" : "no-client");
export const CLIENT_HELP = `Google needs to know this app first, once:
  1. console.cloud.google.com: make a project, and turn on "YouTube Data API v3" and "YouTube Analytics API"
  2. Google Auth Platform: fill in the app's name, add yourself as a user, and publish it ("In production"; as "Testing" it signs you out after 7 days)
  3. Clients > Create client > Desktop app, and download its JSON
  4. put that file at ~/.config/avs/youtube-client.json, then run \`avs youtube signin\` again`;

const random = (n: number): string => Buffer.from(crypto.getRandomValues(new Uint8Array(n))).toString("base64url");

async function ask(form: Record<string, string>, fetcher: Fetch): Promise<z.infer<typeof Given>> {
  const res = await fetcher(TOKEN, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(form).toString() });
  const body: unknown = await res.json().catch(() => ({}));
  const given = Given.safeParse(body);
  if (res.ok && given.success) return given.data;
  const why = (body as { error?: unknown }).error;
  throw new Error(why === "invalid_grant" ? "the sign-in has run out: run `avs youtube signin` again" : `Google did not give a key (${res.status}${typeof why === "string" && /^[a-z_]{1,40}$/u.test(why) ? ` ${why}` : ""})`);
}

/** Opens Google's page and waits for the answer. `open` gets the address; it holds no key. */
export async function signIn(open: (url: string) => void, o: { dir?: string; fetcher?: Fetch; waitMs?: number } = {}): Promise<void> {
  const dir = o.dir ?? configDir(), client = read(Client, clientFile(dir))?.installed;
  if (client === undefined) throw new Error(CLIENT_HELP);
  const [verifier, state] = [random(48), random(24)];
  let done!: (code: string) => void, failed!: (err: Error) => void;
  const code = new Promise<string>((yes, no) => { done = yes; failed = no; });
  const server = Bun.serve({
    port: 0, hostname: "127.0.0.1",
    fetch(req) {
      const q = new URL(req.url).searchParams;
      // Another page could call this address too: only the answer to our own question counts.
      if (q.get("state") !== state) return new Response("This is not the sign-in that was started.", { status: 400 });
      const got = q.get("code");
      if (got === null) failed(new Error("the sign-in was not allowed on Google's page")); else done(got);
      return new Response(got === null ? "Not signed in. You can close this page." : "Signed in. You can close this page.");
    },
  });
  const timer = setTimeout(() => { failed(new Error("nobody answered on Google's page; run it again")); }, o.waitMs ?? 300_000);
  try {
    const back = `http://127.0.0.1:${server.port}`;
    const challenge = Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))).toString("base64url");
    open(`${AUTH}?${new URLSearchParams({ client_id: client.client_id, redirect_uri: back, response_type: "code", scope: SCOPES.join(" "), code_challenge: challenge, code_challenge_method: "S256", state, access_type: "offline", prompt: "consent" })}`);
    const given = await ask({ client_id: client.client_id, ...(client.client_secret === undefined ? {} : { client_secret: client.client_secret }), code: await code, code_verifier: verifier, grant_type: "authorization_code", redirect_uri: back }, o.fetcher ?? fetch);
    if (given.refresh_token === undefined) throw new Error("Google gave no lasting key; run it again");
    keep(dir, { refresh: given.refresh_token, access: given.access_token, until: Date.now() + given.expires_in * 1000 });
  } finally { clearTimeout(timer); void server.stop(); }
}

/** A key that is good now; a new one is asked for a minute before the old one ends. */
export function keyFrom(o: { dir?: string; fetcher?: Fetch } = {}): () => Promise<string> {
  const dir = o.dir ?? configDir();
  return async () => {
    const key = read(Key, keyFile(dir)), client = read(Client, clientFile(dir))?.installed;
    if (key === undefined || client === undefined) throw new Error("not signed in: run `avs youtube signin`");
    if (key.until - Date.now() > 60_000) return key.access;
    const given = await ask({ client_id: client.client_id, ...(client.client_secret === undefined ? {} : { client_secret: client.client_secret }), refresh_token: key.refresh, grant_type: "refresh_token" }, o.fetcher ?? fetch);
    keep(dir, { refresh: given.refresh_token ?? key.refresh, access: given.access_token, until: Date.now() + given.expires_in * 1000 });
    return given.access_token;
  };
}

/** Google is told, and the key is deleted here whatever Google says. */
export async function signOut(o: { dir?: string; fetcher?: Fetch } = {}): Promise<boolean> {
  const dir = o.dir ?? configDir();
  if (!existsSync(keyFile(dir))) return false;
  try {
    const key = read(Key, keyFile(dir))!;
    await (o.fetcher ?? fetch)(REVOKE, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token: key.refresh }).toString() });
  } catch { /* offline, or a file nobody can read: it goes all the same */ }
  rmSync(keyFile(dir));
  return true;
}
