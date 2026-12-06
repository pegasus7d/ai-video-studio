import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "@core/db/client.ts";
import { } from "@core/manifest.ts";
import { putLlmCall, llmCallsFor } from "@core/llm-log.ts";
import { hashBytes } from "@core/hash.ts";

/**
 * "Which instruction produced this video?" must be answerable from the manifest.
 *
 * It was not. `llm_calls` stored the system text and the prompt, so you could read
 * one run's instruction — but comparing two runs meant eyeballing paragraphs, and
 * the one thing worth knowing is whether they were the SAME. Three rounds of one
 * experiment scored 30%, 15% and 85% on one changed instruction; a project that
 * cannot tell which instruction a video came from cannot learn from its own runs.
 *
 * The hashes are computed where the row is written, not passed in, so a caller
 * cannot record a hash that does not match the text beside it.
 */
const freshDb = (): ReturnType<typeof createDb> =>
  createDb(join(mkdtempSync(join(tmpdir(), "avs-llmh-")), "m.db"));

const call = (over: Record<string, unknown> = {}) => ({
  id: `c_${Math.random().toString(36).slice(2)}`,
  runId: "run_a", stage: "script", unitId: "script-0000",
  providerId: "ollama/qwen", model: "qwen2.5:7b-instruct", purpose: "outline:1",
  seq: 0, system: "You write narration.", prompt: "Topic: x", response: "{}",
  durationMs: 10, createdAt: new Date(), ...over,
});

describe("putLlmCall", () => {
  test("hashes the instruction, so two runs can be compared without reading them", () => {
    const db = freshDb();
    putLlmCall(db, call() as never);
    const [row] = llmCallsFor(db, "run_a");
    expect(row?.instructionHash).toBe(hashBytes("You write narration."));
  });

  test("the same instruction with different data hashes the same", () => {
    const db = freshDb();
    putLlmCall(db, call({ prompt: "Topic: one" }) as never);
    putLlmCall(db, call({ prompt: "Topic: two", seq: 1 }) as never);
    const rows = llmCallsFor(db, "run_a");
    expect(rows[0]?.instructionHash).toBe(rows[1]?.instructionHash);
    expect(rows[0]?.promptHash).not.toBe(rows[1]?.promptHash);
  });

  test("a changed instruction is visible as a different hash", () => {
    const db = freshDb();
    putLlmCall(db, call() as never);
    putLlmCall(db, call({ system: "You write narration. Be brief.", seq: 1 }) as never);
    const rows = llmCallsFor(db, "run_a");
    expect(rows[0]?.instructionHash).not.toBe(rows[1]?.instructionHash);
  });

  test("a call with no system instruction still records a prompt hash", () => {
    const db = freshDb();
    putLlmCall(db, call({ system: null }) as never);
    const [row] = llmCallsFor(db, "run_a");
    expect(row?.instructionHash).toBeNull();
    expect(row?.promptHash).toBe(hashBytes("\u0000Topic: x"));
  });
});
