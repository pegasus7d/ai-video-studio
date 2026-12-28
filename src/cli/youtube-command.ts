import { parseFlags } from "@cli/flags.ts";
import type { Said } from "@cli/shorts-command.ts";
import { runCommand } from "@core/sidecar.ts";
import { type Channel, loadChannel } from "@shared/channel/channel.ts";
import { openEpisode } from "@shared/channel/episode-folder.ts";
import { sayWrites } from "@shared/youtube/api.ts";
import { checklist } from "@shared/youtube/by-hand.ts";
import { type Door, openDoor, type Ran, run } from "@shared/youtube/door.ts";
import { changePlaylist, PlaylistOp, playlists, playlistVideos } from "@shared/youtube/playlists.ts";
import { packOf, publish, WHAT, type What } from "@shared/youtube/publish.ts";
import { signIn, signOut } from "@shared/youtube/sign-in.ts";
import { sayStats, videoStats } from "@shared/youtube/stats.ts";
import { applyTidy, type Changed, planTidy, readSaved, savedLists, tidyDir, undoTidy } from "@shared/youtube/tidy.ts";
import { channelVideos } from "@shared/youtube/videos.ts";

const USAGE = `avs youtube signin | signout                     Google's own page, in your browser; the key stays in ~/.config/avs
avs youtube upload <episode>[/hook|/riddle|/funny] [--public] [--altered yes|no] [--again]
avs youtube playlists                            the channel's playlists; with a name after it, what is in one
avs youtube playlists create <name> [--description <words>] [--privacy private|unlisted|public]
avs youtube playlists add|remove|order <name> --videos <id>,<id>...
avs youtube playlists visibility <name> --privacy private|unlisted|public
avs youtube tidy --keep-top <n> [--keep <id>,<id>...]   the other public Shorts become Unlisted; a list is saved first
avs youtube tidy --undo [<list>]                 Public again, from that list (default: the last one)
avs youtube stats <video id>                     what YouTube counted; no opinion on it
avs youtube by-hand                              what YouTube's API cannot do
  Every change is a dry run that prints each call, until you add --confirm. --mock: a made-up channel, nothing is sent.
`;
export interface YouTubeDeps { readonly channel?: string; readonly door?: Door }

const footer = (door: Door, r: Ran<unknown>): string => (!r.dry ? "" : door.mode === "signed-out" ? "\nDry run: nobody is signed in (`avs youtube signin`). Nothing was sent.\n" : "\nDry run: nothing was sent. Add --confirm to do it.\n");
const unread = (what: string, then: string): Said => ({ code: 0, out: `${what}\n${then}\n\nDry run: nobody is signed in (\`avs youtube signin\`), so the channel cannot be read. Nothing was sent.\n` });
const changed = (c: Changed, to: string): string => `${c.done.length} set to ${to}${c.stopped === undefined ? "" : `; ${c.left.length} left. ${c.stopped}`}`;

async function tidy(door: Door, channel: Channel, f: Record<string, string>, confirmed: boolean): Promise<Said> {
  const head = door.mode === "mock" ? "made-up channel\n" : "";
  if (f["undo"] !== undefined) {
    const file = f["undo"] === "true" ? savedLists(tidyDir(channel)).at(-1) : f["undo"];
    if (file === undefined) return { code: 2, out: `there is no saved list in ${tidyDir(channel)}\n` };
    const saved = readSaved(file);
    if (!door.yt.signedIn) return unread(`From ${file}, ${saved.videos.length} videos that are still Unlisted would be set to Public:`, saved.videos.map((v) => `  PUT /youtube/v3/videos?part=status  ${v.id}  ${v.title}`).join("\n"));
    const r = await run(door, confirmed, (yt) => undoTidy(yt, saved));
    const kept = r.out.skipped.length === 0 ? "" : `\n${r.out.skipped.length} not touched: no longer Unlisted, or gone`;
    return { code: r.out.stopped === undefined ? 0 : 1, out: `${head}${r.dry ? sayWrites(r.writes, { full: false }) : changed(r.out, "Public")}${kept}\n${footer(door, r)}` };
  }
  const keepTop = Number(f["keep-top"]), keep = (f["keep"] ?? "").split(",").filter((x) => x !== "");
  if (!Number.isInteger(keepTop) || keepTop < 1) return { code: 2, out: USAGE };
  if (!door.yt.signedIn) return unread(`Would read every video of the channel, sort its public Shorts by views, and leave the top ${keepTop}${keep.length === 0 ? "" : ` and ${keep.join(", ")}`} alone. The list of the others is saved in ${tidyDir(channel)}, then for each:`, '  PUT /youtube/v3/videos?part=status  {"id": "<the Short>", "status": {<as it is>, "privacyStatus": "unlisted"}}');
  const plan = planTidy(await channelVideos(door.yt), { keepTop, keep });
  const r = await run(door, confirmed, (yt, dry) => applyTidy(yt, plan, dry ? {} : { dir: tidyDir(channel) }));
  const row = (v: { id: string; views: number; title: string }): string => `  ${String(v.views).padStart(8)}  ${v.id}  ${v.title}`;
  return { code: r.out.stopped === undefined ? 0 : 1, out: [`${head}stay Public (${plan.keep.length}):`, ...plan.keep.map(row), `become Unlisted (${plan.go.length}):`, ...plan.go.map(row),
    ...(plan.unsure.length === 0 ? [] : [`not touched, YouTube does not say whether these are Shorts (${plan.unsure.length}):`, ...plan.unsure.map(row)]), "",
    ...(r.dry ? [sayWrites(r.writes, { full: false })] : [changed(r.out, "Unlisted"), ...("file" in r.out && r.out.file !== undefined ? [`undo: avs youtube tidy --undo ${r.out.file} --confirm`] : [])])].join("\n") + `\n${footer(door, r)}` };
}

async function lists(door: Door, args: ReadonlyArray<string>, f: Record<string, string>, confirmed: boolean): Promise<Said> {
  const [verb, name] = args.filter((a, i) => !a.startsWith("--") && !(args[i - 1]?.startsWith("--") === true && !["--confirm", "--mock"].includes(args[i - 1]!)));
  const ops = ["create", "add", "remove", "order", "visibility"];
  if (verb === undefined || !ops.includes(verb)) {
    if (!door.yt.signedIn) return unread("Would read:", "  GET /youtube/v3/playlists?part=snippet,status,contentDetails&mine=true");
    const all = await playlists(door.yt), one = all.find((p) => p.id === verb || p.title === verb);
    if (verb !== undefined && one === undefined) return { code: 2, out: `there is no playlist "${verb}"\n` };
    return { code: 0, out: `${(one === undefined ? all.map((p) => `${p.privacy.padEnd(9)}${String(p.count).padStart(4)}  ${p.id}  ${p.title}`) : (await playlistVideos(door.yt, one.id)).map((v, i) => `${String(i + 1).padStart(4)}  ${v.id}  ${v.title}`)).join("\n")}\n` };
  }
  const videos = f["videos"]?.split(",").map((v) => v.trim());
  const op = PlaylistOp.safeParse({ op: verb, ...(verb === "create" ? { title: name, description: f["description"] } : { playlist: name }), ...(verb === "create" || verb === "visibility" ? { privacy: f["privacy"] } : { videos }) });
  if (!op.success) return { code: 2, out: `${op.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}\n\n${USAGE}` };
  if (!door.yt.signedIn && op.data.op !== "create") return unread(`Would find the playlist "${name}" and then: ${JSON.stringify(op.data)}`, op.data.op === "visibility" ? "  PUT /youtube/v3/playlists?part=snippet,status" : `  ${{ add: "POST", remove: "DELETE", order: "PUT" }[op.data.op]} /youtube/v3/playlistItems, for each video`);
  const r = await run(door, confirmed, (yt) => changePlaylist(yt, op.data));
  return { code: 0, out: `${r.dry && r.writes.length > 0 ? sayWrites(r.writes) : r.out}\n${footer(door, r)}` };
}

/** `avs youtube` (ADR 0057), on the code the Channel page uses. */
export async function youtubeCommand(args: ReadonlyArray<string>, o: YouTubeDeps = {}): Promise<Said> {
  const [verb, target] = args, f = parseFlags(args), confirmed = f["confirm"] !== undefined;
  try {
    if (verb === "by-hand") return { code: 0, out: `${checklist()}\n` };
    if (verb === "signin") { await signIn((url) => { process.stderr.write(`Opening Google in your browser. If it does not open:\n${url}\n`); void runCommand("open", [url]); }); return { code: 0, out: "Signed in.\n" }; }
    if (verb === "signout") return { code: 0, out: await signOut() ? "Signed out, and the key is deleted.\n" : "Nobody was signed in.\n" };
    const channel = loadChannel(o.channel), door = o.door ?? openDoor({ mock: f["mock"] !== undefined });
    if (verb === "tidy") return await tidy(door, channel, f, confirmed);
    if (verb === "playlists") return await lists(door, args.slice(1), f, confirmed);
    if (verb === "stats" && target !== undefined) return door.yt.signedIn ? { code: 0, out: `${sayStats(await videoStats(door.yt, target))}\n` } : unread("Would read:", `  GET /youtube/v3/videos?part=snippet,statistics&id=${target}\n  GET youtubeanalytics /v2/reports, watch time and average view of that video`);
    if (verb === "upload" && target !== undefined) {
      const at = target.lastIndexOf("/"), last = target.slice(at + 1), short = at > 0 && (WHAT as readonly string[]).includes(last);
      const e = openEpisode(short ? target.slice(0, at) : target, channel.episodes, { paths: true });
      if (f["altered"] !== undefined && !["yes", "no"].includes(f["altered"])) return { code: 2, out: USAGE };
      const pack = packOf(e, short ? last as What : "episode", channel);
      const r = await run(door, confirmed, (yt, dry) => publish(yt, e, pack, channel, { dry, public: f["public"] !== undefined, again: f["again"] !== undefined, ...(f["altered"] === undefined ? {} : { altered: f["altered"] === "yes" }) }));
      const after = [...pack.notes.map((n) => `! ${n}`), ...(f["altered"] === undefined ? ["! the question about AI-made content is left for you in Studio: say --altered yes or --altered no to answer it here"] : []),
        checklist((w) => /comment|End screens|related/u.test(w)), ...(pack.comment === undefined ? [] : [`The comment to pin:\n${pack.comment}`])];
      return { code: 0, out: `${r.dry ? sayWrites(r.writes) : r.out.says.join("\n")}\n\n${after.join("\n")}\n${footer(door, r)}` };
    }
  } catch (err) { return { code: 1, out: `${err instanceof Error ? err.message : String(err)}\n` }; }
  return { code: verb === undefined || verb === "--help" ? 0 : 2, out: USAGE };
}
