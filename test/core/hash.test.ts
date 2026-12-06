import { describe, expect, test } from "bun:test";
import { hashBytes, hashJson } from "@core/hash.ts";

describe("hashBytes", () => {
  test("is deterministic", () => {
    expect(hashBytes("hello")).toBe(hashBytes("hello"));
  });

  test("differs for different content", () => {
    expect(hashBytes("hello")).not.toBe(hashBytes("hellp"));
  });

  test("is a stable, fixed-width lowercase hex digest", () => {
    expect(hashBytes("hello")).toMatch(/^[0-9a-f]{64}$/);
  });

  test("treats a string and its UTF-8 bytes identically", () => {
    expect(hashBytes("héllo")).toBe(hashBytes(new TextEncoder().encode("héllo")));
  });
});

describe("hashJson", () => {
  test("is independent of key order — params must hash equal regardless of authoring order", () => {
    expect(hashJson({ steps: 4, width: 1920 })).toBe(hashJson({ width: 1920, steps: 4 }));
  });

  test("is independent of key order at depth", () => {
    expect(hashJson({ a: { x: 1, y: 2 }, b: 3 })).toBe(hashJson({ b: 3, a: { y: 2, x: 1 } }));
  });

  test("respects array order — a shot list is not a set", () => {
    expect(hashJson([1, 2])).not.toBe(hashJson([2, 1]));
  });

  test("distinguishes types that stringify alike", () => {
    expect(hashJson({ n: 1 })).not.toBe(hashJson({ n: "1" }));
  });

  test("distinguishes absent from undefined-valued keys", () => {
    expect(hashJson({ a: 1 })).toBe(hashJson({ a: 1, b: undefined }));
  });

  test("is stable for nested empty containers", () => {
    expect(hashJson({ a: {}, b: [] })).toBe(hashJson({ b: [], a: {} }));
  });

  test("rejects non-finite numbers rather than hashing them as null", () => {
    expect(() => hashJson({ n: NaN })).toThrow();
    expect(() => hashJson({ n: Infinity })).toThrow();
  });
});
