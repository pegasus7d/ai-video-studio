import { describe, expect, test } from "bun:test";
import { exportedShapes, unclaimed } from "@scripts/schemas.ts";

/**
 * The entity registry, enforced.
 *
 * `docs/SCHEMAS.md` exists so two people cannot both invent `Shot`, and rule 2
 * says claim a name before you write it. Nothing enforced that, so it rotted
 * exactly as predicted: fourteen shapes went in across one session without being
 * claimed, `ShotFacts` among them, which four modules now import. Its own text
 * admits the rot and says generating the table is owed.
 *
 * A generator is the wrong tool — the registry records WHO OWNS a shape and what
 * it derives from, which no scanner can know. A check is the right one: the scan
 * finds every exported shape, and a name missing from the doc fails the build. The
 * human still writes the row.
 */
const shapes = exportedShapes();

describe("the scan", () => {
  test("finds exported interfaces and types", () => {
    expect(shapes.has("Timeline")).toBe(true);
    expect(shapes.has("Upload")).toBe(true);
  });

  test("finds drizzle tables, which are the source of truth for persisted shapes", () => {
    expect(shapes.has("uploads")).toBe(true);
    expect(shapes.has("threads")).toBe(true);
  });

  test("records where each one lives, so the failure says what to write", () => {
    expect(shapes.get("Upload")).toBe("src/api/upload-store.ts");
  });

  test("ignores tests, which are not entities anyone else imports", () => {
    expect([...shapes.values()].some((p) => p.includes("__tests__"))).toBe(false);
    expect([...shapes.values()].some((p) => p.startsWith("test/"))).toBe(false);
  });
});

describe("the gate", () => {
  test("every exported shape is claimed in docs/SCHEMAS.md", () => {
    // If this fails, add the row — do not delete the name from the scan. The point
    // of the registry is that the next person can find the owner.
    expect(unclaimed()).toEqual([]);
  });

  test("a name nobody wrote down is reported with its file", () => {
    const missing = unclaimed(new Map([["Invented", "src/core/nowhere.ts"]]));
    expect(missing).toEqual(["Invented (src/core/nowhere.ts)"]);
  });
});
