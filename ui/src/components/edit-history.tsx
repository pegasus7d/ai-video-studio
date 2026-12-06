import { GitBranch, Undo2, Check } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { describeOp } from "@/lib/edit-describe";
import type { EditGraphView, GraphNode } from "@/lib/edit-types";

/**
 * The edit history, as the path you are standing on plus the branches you are not.
 *
 * Not a full tree drawing: a DAG renders badly in a sidebar and the question people
 * actually have is "what is applied right now, and what did I leave behind". So the
 * current path is a list, and a fork shows as an alternative you can step onto.
 */
export function EditHistory({
  graph, head, onSelect,
}: {
  graph: EditGraphView;
  head: string | undefined;
  onSelect: (id: string | undefined) => void;
}) {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const path: GraphNode[] = [];
  let cursor = head;
  while (cursor !== undefined) {
    const node = byId.get(cursor);
    if (node === undefined) break;
    path.unshift(node);
    cursor = node.parent ?? undefined;
  }
  const onPath = new Set(path.map((n) => n.id));
  const elsewhere = graph.nodes.filter((n) => !onPath.has(n.id));

  if (graph.nodes.length === 0) {
    return <p className="text-xs text-muted-foreground">No edits yet.</p>;
  }

  return (
    <div className="flex flex-col gap-1.5">
      {path.map((n, i) => (
        <Card key={n.id} className="flex items-center gap-2.5 px-3 py-2">
          <Check className="h-3.5 w-3.5 shrink-0 text-success" />
          <span className="flex-1 truncate text-xs">{describeOp(n.op)}</span>
          {graph.branchPoints.includes(n.id) && (
            <Badge variant="default" title="history forks here">
              <GitBranch className="h-2.5 w-2.5" />
            </Badge>
          )}
          {/* Undo is "stand on the parent". Nothing is deleted, so this is reversible. */}
          {i === path.length - 1 && (
            <Button variant="ghost" size="sm" onClick={() => onSelect(n.parent ?? undefined)}>
              <Undo2 className="h-3 w-3" /> undo
            </Button>
          )}
        </Card>
      ))}

      {elsewhere.length > 0 && (
        <>
          <p className="mt-2 text-[11px] uppercase tracking-wide text-muted-foreground">
            Other branches
          </p>
          {elsewhere.map((n) => (
            <Card
              key={n.id}
              className={cn(
                "flex cursor-pointer items-center gap-2.5 px-3 py-2 opacity-60",
                "hover:opacity-100",
              )}
              onClick={() => onSelect(n.id)}
            >
              <GitBranch className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              <span className="flex-1 truncate text-xs">{describeOp(n.op)}</span>
              <span className="text-[11px] text-muted-foreground">step onto</span>
            </Card>
          ))}
        </>
      )}
    </div>
  );
}
