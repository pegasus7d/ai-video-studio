import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "@core/db/client.ts";
import { loadRecipe } from "@core/config/load.ts";
import { createThread, messagesFor } from "@core/thread-store.ts";
import { recipeForRun, recipeReply } from "@api/chat-recipe.ts";
import { workingRecipe } from "@core/thread-recipe.ts";

/** The chat's half of ADR 0045: the same ops as the hand, from words; and the recipe a run from this thread takes. */
const dir = mkdtempSync(join(tmpdir(), "chat-recipe-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const db = createDb(join(dir, "m.db"));
const recipesDir = join(dir, "recipes");
const say = (threadId: string, text: string) => recipeReply(db, threadId, text, recipesDir);
const last = (threadId: string) => JSON.parse(messagesFor(db, threadId).at(-1)!.payload) as Record<string, unknown>;

describe("recipeReply", () => {
  test("use 1 take: kept in the thread as the chat's, and the reply says what changed", async () => {
    const id = createThread(db, "t");
    const out = await say(id, "use 1 take");
    expect(out?.body).toMatchObject({ kind: "recipe", by: "chat", described: ["sdcpp/minimax-h3: takes = 1"], about: [{ node: "video", was: 2 }] });
    expect(out?.body["units"]).toBeGreaterThan(0);
    expect(last(id)).toMatchObject({ kind: "recipe", by: "chat" });
    expect((await workingRecipe(db, id, recipesDir)).recipe.providers["sdcpp/minimax-h3"]?.["takes"]).toBe(1);
  });
  test("turn on upscale lights the finish node", async () => {
    const id = createThread(db, "t");
    await say(id, "turn on upscale");
    expect((await workingRecipe(db, id, recipesDir)).recipe.route["finish"]).toEqual(["comfy/finish"]);
  });
  test("a change the recipe refuses is answered with the reason, said in the thread", async () => {
    const id = createThread(db, "t");
    const out = await say(id, "turn off beats");
    expect(out?.body["kind"]).toBe("refused");
    expect(String(out?.body["reason"])).toMatch(/needs beats/u);
    expect(last(id)["kind"]).toBe("refused");
  });
  test("words about something else are not answered here", async () => {
    expect(await say(createThread(db, "t"), "make a video about Voyager 1")).toBeUndefined();
  });
  test("save as, then another thread picks it up by name", async () => {
    const a = createThread(db, "a");
    await say(a, "use 1 take");
    expect((await say(a, "save this as one-take"))?.body).toMatchObject({ kind: "recipe", described: ["saved as the one-take recipe"] });
    expect((await loadRecipe("one-take", recipesDir)).providers["sdcpp/minimax-h3"]?.["takes"]).toBe(1);
    const b = createThread(db, "b");
    await say(b, "use the one-take recipe");
    expect((await workingRecipe(db, b, recipesDir)).base).toBe("one-take");
    expect((await say(b, "use the nope recipe"))?.body["kind"]).toBe("refused");
  });
});

describe("recipeForRun", () => {
  const forRun = (threadId: string | undefined, o: { minutes: number; confirmed?: boolean; painted?: "preview" | "final" }) =>
    recipeForRun(db, threadId, { minutes: o.minutes, confirmed: o.confirmed, painted: o.painted === undefined ? undefined : { quality: o.painted, profileId: "animated-3d" } }, recipesDir);

  test("a thread nobody edited, making an ordinary film: the chat's own pick, nothing to ask", async () => {
    expect(await forRun(createThread(db, "t"), { minutes: 4 })).toEqual({});
    expect(await forRun(undefined, { minutes: 4 })).toEqual({});
  });
  test("an edited thread runs a copy of its recipe, by content", async () => {
    const id = createThread(db, "t");
    await say(id, "use the mock recipe");
    await say(id, "cut captions from compose");
    const out = await forRun(id, { minutes: 1 });
    if (!("profileId" in out) || out.profileId === undefined) throw new Error("expected a recipe to run");
    expect(out.profileId).toMatch(/^\.work\/[0-9a-f]{12}$/u);
    expect(existsSync(join(recipesDir, `${out.profileId}.yaml`))).toBe(true);
    expect((await loadRecipe(out.profileId, recipesDir)).wires?.["compose"]).not.toContain("stt");
    expect(await forRun(id, { minutes: 1 })).toEqual(out);
  });
  test("a painted film at full quality is more than three units: asked first, run when confirmed", async () => {
    const id = createThread(db, "t");
    const asked = await forRun(id, { minutes: 0.5, painted: "final" });
    expect("ask" in asked && asked.ask.units).toBeGreaterThan(3);
    expect(await forRun(id, { minutes: 0.5, painted: "final", confirmed: true })).toEqual({});
  });
  test("previews of a short film are under three units: not asked", async () => {
    expect(await forRun(createThread(db, "t"), { minutes: 0.25, painted: "preview" })).toEqual({});
  });
  test("an edited painted recipe is estimated by its own settings, not the words", async () => {
    const id = createThread(db, "t");
    await say(id, "use 1 take");
    await say(id, "set quality to preview");
    const out = await forRun(id, { minutes: 0.5, painted: "final" });
    expect("ask" in out).toBe(false);
    expect(out).toMatchObject({ recipeRules: true });
  });
});
