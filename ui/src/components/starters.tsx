import { useState } from "react";
import { Box, Film, MessagesSquare, Scissors, Sparkles, type LucideIcon } from "lucide-react";
import type { Attachment } from "@/components/composer";

/** What it makes, what it edits, and which part of that is not on this machine. */
export const HOME_LINE = "Makes 3D reels, talking scenes and narrated videos, and joins and edits your own clips. " +
  "3D pictures are painted on your Colab GPU; everything else runs on this Mac.";

/** What the composer lends the chips under it. */
export interface Below {
  readonly attachments: ReadonlyArray<Attachment>;
  readonly typed: boolean;
  /** Write a sentence in the box. Never sends it: some of these cost GPU time. */
  readonly fill: (text: string) => void;
  /** Open the file picker. */
  readonly pick: () => void;
}

const EDITS = ["trim the first clip to 5 seconds", "put the second clip first", "trim the dead air", "add background music", "add captions", "crossfade into the second clip"];
const SUGGESTIONS = [
  { label: "join with a crossfade", text: "join these with a crossfade", clips: 2 },
  { label: "trim to 20 s", text: "trim to 20 seconds", clips: 1 },
];

export const starters = (home: boolean) => (b: Below) => <Starters {...b} home={home} />;

function Starters({ attachments, typed, fill, pick, home }: Below & { home: boolean }) {
  const [edits, setEdits] = useState(false);
  const clips = attachments.filter((a) => a.kind === "video").length;
  if (clips > 0) {
    return typed ? null : <Row>{SUGGESTIONS.filter((s) => clips >= s.clips).map((s) => <Chip key={s.label} label={s.label} onClick={() => fill(s.text)} />)}</Row>;
  }
  if (!home) return null;
  return (
    <>
      <Row>
        <Chip icon={Box} label="Make a 3D reel" onClick={() => fill("make a 3D reel: Juno jumps into the foam pit while Pim cheers")} />
        <Chip icon={MessagesSquare} label="Make a talking scene" onClick={() => fill("make a talking scene about Juno wanting to jump into the foam, and Pim being worried")} />
        <Chip icon={Film} label="Join my videos" onClick={pick} />
        <Chip icon={Scissors} label="Edit a video" onClick={() => setEdits(!edits)} />
        <Chip icon={Sparkles} label="See the frames" onClick={() => fill("show me the frames")} />
      </Row>
      {edits && (
        <>
          <p className="mt-4 text-center text-xs text-muted-foreground">Attach your clips and say join these; then, for example:</p>
          <Row>{EDITS.map((e) => <Chip key={e} label={e} onClick={() => fill(e)} />)}</Row>
        </>
      )}
    </>
  );
}

const Row = ({ children }: { children: React.ReactNode }) => <div className="mt-4 flex flex-wrap justify-center gap-2">{children}</div>;

function Chip({ icon: Icon, label, onClick }: { icon?: LucideIcon; label: string; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="flex items-center gap-2 rounded-xl border border-border bg-card/60 px-3.5 py-2 text-xs text-muted-foreground
                 transition hover:border-primary/40 hover:bg-card hover:text-foreground"
    >
      {Icon !== undefined && <Icon className="h-3.5 w-3.5" />} {label}
    </button>
  );
}
