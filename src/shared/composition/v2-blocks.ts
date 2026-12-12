import { loadBlocks, type Block } from "@core/block.ts";
import type { Element } from "@core/timeline-elements.ts";
import { escapeHtml } from "@shared/composition.ts";
import type { Placed } from "@shared/composition/v2-motion.ts";

/**
 * Blocks in an IR v2 composition (ADR 0022), split from v2.ts so the builder only
 * gains a `case`. A block's `<template>` becomes the element's markup with every
 * `data-var` filled as escaped text; its style and `mount()` go in the page once;
 * each element calls `mount` on the paused timeline with its values.
 *
 * Params ride inside a `<script>`, so `<` is escaped there too: a model's title of
 * `</script>` must stay a string.
 */
type BlockEl = Extract<Element, { kind: "block" }>;

const json = (v: unknown): string => JSON.stringify(v).replace(/</gu, "\\u003c");
const secs = (ms: number): number => Math.round(ms) / 1000;
const TEMPLATE = /<template>([\s\S]*)<\/template>/u;

export function blocksFor(elements: ReadonlyArray<Element>): ReadonlyMap<string, Block> {
  const ids = new Set(elements.flatMap((e) => (e.kind === "block" ? [e.blockId] : [])));
  if (ids.size === 0) return new Map();
  const all = loadBlocks();
  for (const id of ids) if (!all.has(id)) throw new Error(`no block "${id}" in compositions/blocks (find_block lists them)`);
  return all;
}

/** The manifest's defaults under the element's own values. */
export function paramsOf(e: BlockEl, block: Block): Record<string, string | number | boolean> {
  const defaults = Object.fromEntries(Object.entries(block.manifest.variables).map(([k, v]) => [k, v.default]));
  return { ...defaults, ...e.params };
}

export function blockMarkup(e: BlockEl, blocks: ReadonlyMap<string, Block>): string {
  const block = blocks.get(e.blockId) as Block;
  const p = paramsOf(e, block);
  const inner = TEMPLATE.exec(block.html)?.[1] ?? "";
  return inner.replace(/(<(\w+)[^>]*\sdata-var=["'](\w+)["'][^>]*>)(<\/\2>)/gu,
    (_, open: string, _tag: string, name: string, close: string) => `${open}${escapeHtml(String(p[name] ?? ""))}${close}`);
}

/** Each used block's style and mount(), once. */
export function blockHead(blocks: ReadonlyMap<string, Block>, elements: ReadonlyArray<Element>): string {
  const used = [...new Set(elements.flatMap((e) => (e.kind === "block" ? [e.blockId] : [])))].sort();
  return used.map((id) => (blocks.get(id) as Block).html.replace(TEMPLATE, "")).join("\n");
}

/** `baked` gives a baked block's frames (v2-bake.ts); they ride as mount()'s seventh argument. */
export function blockMounts(placed: ReadonlyArray<Placed>, blocks: ReadonlyMap<string, Block>,
  baked: (e: BlockEl, block: Block, durationMs: number) => unknown = () => undefined): string {
  return placed.map(({ dom, element: e, startMs, endMs }) => {
    if (e.kind !== "block") return "";
    const block = blocks.get(e.blockId) as Block;
    const sync = Object.fromEntries(Object.entries({ ...block.manifest.syncPoints, ...e.sync })
      .map(([k, ms]) => [k, secs(startMs + ms)]));
    const b = baked(e, block, endMs - startMs);
    return `
      window.__blocks["${e.blockId}"](timeline, document.getElementById("${dom}i"), ${json(paramsOf(e, block))}, ${secs(startMs)}, ${secs(endMs - startMs)}, ${json(sync)}${b === undefined ? "" : `, ${json(b)}`});`;
  }).join("");
}
