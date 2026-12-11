import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { blockProblems } from "@scripts/blocks.ts";

/**
 * `blocks:check`, the static half (plan 07 S5; ADR 0022). A block is written by a
 * person and filled by a model, so the manifest is the whole contract between them:
 * a variable the HTML reads and the manifest does not declare is one no model can
 * ever set, and a script from a CDN is a render that depends on the internet.
 */
const MANIFEST = `id: card
title: Card
description: A word on a card.
tags: [title]
canvas: any
duration: { min: 1, max: 6 }
syncPoints: { in: 0 }
variables:
  text: { role: content, type: text, maxLength: 40, default: "Hello" }
  size: { role: layout, type: number, min: 2, max: 9, default: 5 }
`;

const HTML = `<template><div class="card"><p data-var="text"></p></div></template>
<style>.card p { margin: 0; }</style>
<script>
  window.__blocks = window.__blocks || {};
  window.__blocks["card"] = function (tl, host, p, at, dur, s) {
    tl.fromTo(host.querySelector("p"), { opacity: 0 }, { opacity: 1, fontSize: p.size + "vh", duration: 0.3 }, s.in);
  };
</script>
`;

function root(blocks: Record<string, { yaml?: string; html?: string }>): string {
  const dir = mkdtempSync(join(tmpdir(), "avs-blocks-"));
  for (const [id, b] of Object.entries(blocks)) {
    mkdirSync(join(dir, id));
    writeFileSync(join(dir, id, "block.yaml"), b.yaml ?? MANIFEST.replace("id: card", `id: ${id}`));
    writeFileSync(join(dir, id, "block.html"), b.html ?? HTML);
  }
  return dir;
}

describe("blockProblems", () => {
  test("says nothing about a block that keeps its contract", () => {
    expect(blockProblems(root({ card: {} }))).toEqual([]);
  });

  test("a block reading an undeclared variable fails, naming it", () => {
    const problems = blockProblems(root({ card: { html: HTML.replace("p.size", "p.weight") } }));
    expect(problems.join("\n")).toContain('reads "weight"');
  });

  test("a variable read through data-var counts as read", () => {
    const problems = blockProblems(root({ card: { html: HTML.replace('data-var="text"', 'data-var="name"') } }));
    expect(problems.join("\n")).toContain('reads "name"');
  });

  test("a declared variable nothing reads fails too: a knob attached to nothing", () => {
    const problems = blockProblems(root({ card: { html: HTML.replace("p.size", "5") } }));
    expect(problems.join("\n")).toContain('"size" is declared and never read');
  });

  test("a block with a CDN script fails", () => {
    const cdn = `<script src="https://cdn.jsdelivr.net/npm/gsap@3/dist/gsap.min.js"></script>\n${HTML}`;
    expect(blockProblems(root({ card: { html: cdn } })).join("\n")).toContain("network");
  });

  test("a manifest that does not parse fails, naming the block", () => {
    expect(blockProblems(root({ card: { yaml: MANIFEST.replace("min: 2, max: 9", "min: 9, max: 2") } })).join("\n"))
      .toContain("card");
  });

  test("the folder name is the id", () => {
    expect(blockProblems(root({ other: { yaml: MANIFEST } })).join("\n")).toContain('declares id "card"');
  });

  test("a block that does not register its mount() under its own id fails", () => {
    const problems = blockProblems(root({ card: { html: HTML.replace('__blocks["card"]', '__blocks["kard"]') } }));
    expect(problems.join("\n")).toContain("mount");
  });

  test("a default outside its own range fails", () => {
    const problems = blockProblems(root({ card: { yaml: MANIFEST.replace("default: 5", "default: 12") } }));
    expect(problems.join("\n")).toContain("size");
  });

  test("every block in the repo keeps the contract", () => {
    expect(blockProblems("compositions/blocks")).toEqual([]);
  });
});
