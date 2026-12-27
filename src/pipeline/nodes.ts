import type { Artifact } from "@core/db/schema.ts";
import type { Profile } from "@core/config/profile.schema.ts";
import { FIELD, MAKES } from "@core/medium.ts";
import { inputsOfNode, type RunNode } from "@core/recipe-nodes.ts";

/**
 * What a node is handed (ADR 0049), as its stage expects it: artifacts named by kind. No stage
 * knows there are nodes. An added node's units carry its id so two nodes of a kind never share a
 * file; they are given back their kind's names here, where the next stage reads them.
 */
const indexOf = (unitId: string): string => unitId.split("-").at(-1) ?? unitId;

export function feed(profile: Profile, node: RunNode, produced: ReadonlyMap<string, Artifact[]>, fed: ReadonlyMap<string, ReadonlyArray<Artifact>>): Artifact[] {
  return inputsOfNode(profile, node).flatMap(({ from, as }) => {
    const rows = produced.get(from.id) ?? [];
    if (from.kind === as) return from.added ? rows.map((r) => ({ ...r, unitId: `${as}${r.unitId.slice(from.id.length)}` })) : rows;
    // A pass standing where the thing it repainted stood: that thing, with the new file in it. Same shot, same length, same sound.
    const medium = MAKES[as];
    if (medium === undefined) return [];
    const field = FIELD[medium];
    const originals = new Map((fed.get(from.id) ?? []).filter((a) => a.stage === as).map((a) => [indexOf(a.unitId), a]));
    return rows.flatMap((r) => {
      const original = originals.get(indexOf(r.unitId));
      const file = (r.out as Record<string, unknown> | null)?.[field];
      return original === undefined || file === undefined ? [] : [{ ...original, id: r.id, paths: r.paths, out: { ...(original.out as object), [field]: file } }];
    });
  });
}

/** An added node's units, named for it: `finish-000` of `finish-2` is `finish-2-000`. */
export function named<U extends { readonly unitId: string }>(node: RunNode, units: ReadonlyArray<U>): ReadonlyArray<U> {
  if (!node.added) return units;
  return units.map((u) => ({ ...u, unitId: u.unitId.startsWith(node.kind) ? `${node.id}${u.unitId.slice(node.kind.length)}` : `${node.id}-${u.unitId}` }));
}
