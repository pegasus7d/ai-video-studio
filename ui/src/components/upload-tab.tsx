import { useState } from "react";
import { AskFirst } from "@/components/ask-first";
import type { ChannelView, PackView } from "@/lib/channel-types";

const NAME = { episode: "Full episode", hook: "Short: the hook", riddle: "Short: the riddle", funny: "Short: the funny one" } as const;

/** What can go up: an episode and its Shorts, each with the words it goes up with. */
export function UploadTab({ view, onChanged }: { view: ChannelView; onChanged: () => void }) {
  if (view.packs.length === 0) return <p className="text-sm text-muted-foreground">No finished episode. An episode is a folder with one film in its <code>final/</code>; <code>channel.yaml</code> says where they are.</p>;
  return (
    <div className="space-y-4">
      {view.upload !== undefined && (
        <div role="status" className="rounded-lg border border-border bg-muted/40 px-4 py-3 text-xs">
          <p>{view.upload.what}: {{ going: "going up. You can leave this page; the studio has to stay on.", done: "done", failed: "stopped" }[view.upload.state]}</p>
          {view.upload.says.map((s) => <p key={s} className="text-muted-foreground">{s}</p>)}
        </div>
      )}
      {view.packs.map((p) => <PackCard key={`${p.episode} ${p.what}`} p={p} view={view} onChanged={onChanged} />)}
    </div>
  );
}

function PackCard({ p, view, onChanged }: { p: PackView; view: ChannelView; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [everyone, setEveryone] = useState(false);
  const [altered, setAltered] = useState("");
  const up = p.url !== undefined, ready = p.problems.length === 0;
  return (
    <section aria-label={`${p.episode} ${p.what}`} className="rounded-xl border border-border bg-card p-4">
      <div className="flex gap-4">
        {p.what === "episode" && p.thumbnail && <img src={`/api/youtube/thumbnail/${p.episode}`} alt={`Thumbnail of ${p.episode}`} className="aspect-video w-52 shrink-0 self-start rounded-md object-cover" />}
        <div className="min-w-0 flex-1 space-y-2">
          <p className="text-xs text-muted-foreground">{NAME[p.what]} · {p.episode}{up && <> · <a className="underline" href={p.url} target="_blank" rel="noreferrer">on YouTube</a></>}</p>
          <h3 className="text-sm font-medium">{p.title}</h3>
          {p.description !== "" && <p className={`whitespace-pre-wrap text-xs text-muted-foreground ${open ? "" : "line-clamp-3"}`}>{p.description}</p>}
          {p.description !== "" && <button type="button" className="text-xs underline" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Less" : "All of it"}</button>}
          {open && <p className="text-xs text-muted-foreground">Tags: {p.tags.join(", ") || "none"}<br />Playlist: {p.playlist}<br />Not made for kids</p>}
          {p.comment !== undefined && <p className="text-xs">To pin by hand: <span className="text-muted-foreground">{p.comment}</span></p>}
          {p.problems.map((x) => <p key={x} role="alert" className="text-xs text-destructive">{x}</p>)}
          {p.notes.map((x) => <p key={x} className="text-xs text-muted-foreground">{x}</p>)}
          {ready && (!up || p.missing === true) && (
            <AskFirst label={up ? "Finish it" : "Upload"} path="youtube/upload" yes={up ? "Finish it" : everyone ? "Upload it for everyone" : "Upload it as Private"} canSend={view.mode !== "signed-out"} disabled={view.upload?.state === "going"} onDone={onChanged}
                      body={{ episode: p.episode, what: p.what, public: everyone, ...(altered === "" ? {} : { altered: altered === "yes" }) }}>
              {!up && <>
                <select aria-label="Who can see it" className="h-8 rounded-md border border-border bg-card px-2 text-xs" value={everyone ? "public" : "private"} onChange={(e) => setEveryone(e.target.value === "public")}>
                  <option value="private">Private</option><option value="public">Public</option>
                </select>
                <select aria-label="AI-made content" className="h-8 rounded-md border border-border bg-card px-2 text-xs" value={altered} onChange={(e) => setAltered(e.target.value)}>
                  <option value="">AI question: answer in Studio</option><option value="yes">Realistic AI content: yes</option><option value="no">Realistic AI content: no</option>
                </select>
              </>}
            </AskFirst>
          )}
        </div>
      </div>
    </section>
  );
}
