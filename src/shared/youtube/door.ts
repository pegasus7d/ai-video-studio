import { httpYouTube, onPaper, signedOut, type Write, type YouTube } from "@shared/youtube/api.ts";
import { mockChannel } from "@shared/youtube/mock-channel.ts";
import { keyFrom, signInState } from "@shared/youtube/sign-in.ts";

/** Which YouTube this is: the owner's, nobody's, or the made-up one. */
export interface Door { readonly yt: YouTube; readonly mode: "signed-in" | "signed-out" | "mock" }
let mock: YouTube | undefined;
export function openDoor(o: { mock?: boolean; dir?: string } = {}): Door {
  if (o.mock === true || process.env["AVS_YOUTUBE"] === "mock") return { yt: mock ??= mockChannel(), mode: "mock" };
  return signInState(o.dir) === "signed-in" ? { yt: httpYouTube(keyFrom(o.dir === undefined ? {} : { dir: o.dir })), mode: "signed-in" } : { yt: signedOut, mode: "signed-out" };
}

export interface Ran<T> { readonly dry: boolean; readonly writes: ReadonlyArray<Write>; readonly out: T }
/** Runs a change: on paper, unless it was confirmed and somebody is signed in. */
export async function run<T>(door: Door, confirmed: boolean, change: (yt: YouTube, dry: boolean) => Promise<T>): Promise<Ran<T>> {
  if (confirmed && door.yt.signedIn) return { dry: false, writes: [], out: await change(door.yt, false) };
  const paper = onPaper(door.yt), out = await change(paper, true);
  return { dry: true, writes: paper.writes, out };
}
