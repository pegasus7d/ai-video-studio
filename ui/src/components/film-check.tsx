import { AlertTriangle, CheckCircle2, Loader2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

/**
 * What is weak about this film, in the box where the person is.
 *
 * A measurement nobody sees is worth nothing. On the last real film the check
 * found six things and four were ones nobody had noticed — and they were in a
 * terminal, where the person watching the video never looks.
 *
 * Worst first, with the measurement on every line: a finding without a number
 * is an opinion, and this product has had enough of those.
 */
export interface Finding {
  rule: string;
  level: "P0" | "P1" | "P2" | "info";
  atMs: number;
  shot?: string;
  measured: Record<string, number>;
  floor: Record<string, number>;
  message: string;
}

export type EvidenceState = "passed" | "failed" | "not_run";

/** "12 passed · not run: text_below_floor, …" — so a clean card is never read as a full one. */
function EvidenceLine({ evidence }: { evidence: Record<string, EvidenceState> | undefined }) {
  if (evidence === undefined) return null;
  const all = Object.entries(evidence);
  const passed = all.filter(([, s]) => s === "passed").length;
  const notRun = all.filter(([, s]) => s === "not_run").map(([r]) => r);
  return (
    <p className="mt-1.5 text-[11px] text-muted-foreground/80">
      {passed} passed{notRun.length > 0 && ` · not run: ${notRun.join(", ")}`}
    </p>
  );
}

/**
 * The server already ranks, in `film-check/rules.ts`. This repeats it because
 * the card renders whatever JSON it is handed, and a P2 displayed above a P0
 * would be a real failure if that endpoint ever changed. Small, duplicated on
 * purpose, and the two cannot drift silently: both are tested on the order.
 */
const RANK: Record<Finding["level"], number> = { P0: 0, P1: 1, P2: 2, info: 3 };

const TONE: Record<Finding["level"], string> = {
  P0: "text-destructive",
  P1: "text-accent",
  P2: "text-muted-foreground",
  info: "text-muted-foreground",
};

export function FilmCheck({ findings, evidence }: {
  findings: Finding[] | undefined;
  evidence?: Record<string, EvidenceState> | undefined;
}) {
  if (findings === undefined) {
    return (
      <Card className="flex items-center gap-2 px-3.5 py-2 text-sm text-muted-foreground">
        <Loader2 className="h-3.5 w-3.5 animate-spin" /> checking the film…
      </Card>
    );
  }

  if (findings.length === 0) {
    return (
      <Card className="px-3.5 py-3 text-sm">
        <p className="flex items-center gap-2">
          <CheckCircle2 className="h-3.5 w-3.5 text-success" />
          Nothing the check can see is wrong.
        </p>
        {/* Said out loud, because "no findings" would otherwise read as "good". */}
        <p className="mt-1.5 text-xs text-muted-foreground">
          It measures timing, pacing and whether the words can be read. It cannot see a
          frame, so it cannot tell you the pictures are right.
        </p>
        <EvidenceLine evidence={evidence} />
      </Card>
    );
  }

  const ordered = [...findings].sort((a, b) => RANK[a.level] - RANK[b.level] || a.atMs - b.atMs);
  const counts = findings.reduce<Record<string, number>>((acc, f) => {
    acc[f.level] = (acc[f.level] ?? 0) + 1;
    return acc;
  }, {});

  return (
    <Card className="px-3.5 py-3">
      <p className="mb-2 flex items-center gap-2 text-xs text-muted-foreground">
        <AlertTriangle className="h-3 w-3" />
        {["P0", "P1", "P2", "info"]
          .filter((l) => counts[l] !== undefined)
          .map((l) => `${counts[l]} ${l}`)
          .join(" · ")}
      </p>
      <ul className="space-y-1.5">
        {ordered.map((f, i) => (
          <li key={`${f.rule}-${f.atMs}-${i}`} className="flex gap-2 text-[13px] leading-relaxed">
            <span className={cn("mono shrink-0 text-[11px] leading-5", TONE[f.level])}>
              {f.level}
            </span>
            <span className="min-w-0">
              <span className="mono text-[11px] text-muted-foreground">{f.rule}</span>{" "}
              {f.message.replace(/^t=[\d.]+s · /u, "")}
            </span>
          </li>
        ))}
      </ul>
      <EvidenceLine evidence={evidence} />
    </Card>
  );
}
