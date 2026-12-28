/** What the Channel and the Shorts pages are told (ADR 0057). */
export type What = "episode" | "hook" | "riddle" | "funny";
export interface PackView {
  episode: string; what: What; title: string; description: string; tags: string[]; playlist: string; thumbnail: boolean;
  comment?: string; problems: string[]; notes: string[]; url?: string; missing?: boolean;
}
export interface ChannelView {
  channel: string; mode: "signed-in" | "signed-out" | "mock"; packs: PackView[]; byHand: Array<{ what: string; where: string }>;
  upload?: { what: string; state: "going" | "done" | "failed"; says: string[] };
}
export interface PlaylistView { id: string; title: string; privacy: "public" | "unlisted" | "private"; count: number }
export interface VideoRow { id: string; title: string; views: number }
export interface TidyView { keep: VideoRow[]; go: VideoRow[]; unsure: VideoRow[] }
export interface StatsView { id: string; title: string; publishedAt: string; views: number; likes: number; comments: number; watched?: { hours: number; averageS: number; averagePercent: number } }

export interface ShortView {
  id: Exclude<What, "episode">; title: string; end: string; parts: Array<{ from: number; to: number }>; seconds: number; note?: string;
  words: { title: string; description: string; comment: string }; url?: string;
  made?: { seconds: number; lufs: number; peakDb: number; faces: { kept: number; of: number }; problems: string[] };
}
export interface ShortsView { id: string; title: string; link?: string; job?: { doing: string; error?: string }; shorts: ShortView[] }
