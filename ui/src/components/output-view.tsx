import { FileText } from "lucide-react";
import { Card } from "@/components/ui/card";

const VIDEO = /\.(mp4|mov|webm|m4v)$/iu;

/**
 * A run's output, rendered for what it actually is.
 *
 * Not every render provider writes a video: `mock/render` writes a .mock.json so the
 * mock chain can be asserted without ffmpeg. Assuming every output is playable gave a
 * black <video> element with a 0:00 timeline and no way to tell a broken render from a
 * mock one.
 */
export function OutputView({ path }: { path: string }) {
  const href = `/api/file?path=${encodeURIComponent(path)}`;
  const name = path.replace(/^.*\//u, "");

  if (VIDEO.test(path)) {
    return <video controls className="mx-auto mt-5 block max-h-[80vh] max-w-full rounded-lg border border-border bg-black" src={href} />;
  }
  return (
    <Card className="mt-5 flex items-center gap-2.5 px-3 py-2.5 text-muted-foreground">
      <FileText className="h-3.5 w-3.5 shrink-0" />
      <span className="truncate">{name}</span>
      <a href={href} target="_blank" rel="noreferrer" className="ml-auto shrink-0 text-primary-ink hover:underline">
        open
      </a>
    </Card>
  );
}
