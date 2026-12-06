import { createHash } from "node:crypto";

/** Every artifact id, inputHash and paramsHash in the manifest is one of these. */
export type Hash = string;

/** SHA-256 of raw bytes. A string is hashed as its UTF-8 encoding. */
export function hashBytes(input: string | Uint8Array): Hash {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : input;
  return createHash("sha256").update(bytes).digest("hex");
}

/**
 * SHA-256 of a canonical JSON encoding: object keys sorted, `undefined`-valued keys
 * dropped, array order preserved. Two params blocks that differ only in authoring order
 * must produce the same hash, or `isFresh()` would rerun work it already has.
 */
export function hashJson(value: unknown): Hash {
  return hashBytes(canonicalize(value));
}

function canonicalize(value: unknown): string {
  if (value === null) return "null";

  switch (typeof value) {
    case "boolean":
      return value ? "true" : "false";
    case "number":
      if (!Number.isFinite(value)) {
        // JSON.stringify would silently turn these into `null`, collapsing distinct
        // inputs onto one hash. A params block containing NaN is a bug upstream.
        throw new TypeError(`hashJson: non-finite number (${String(value)})`);
      }
      return JSON.stringify(value);
    case "string":
      return JSON.stringify(value);
    case "undefined":
      throw new TypeError("hashJson: undefined is not a JSON value");
    case "bigint":
      throw new TypeError("hashJson: bigint is not a JSON value");
    case "function":
    case "symbol":
      throw new TypeError(`hashJson: ${typeof value} is not a JSON value`);
  }

  if (Array.isArray(value)) {
    return `[${value.map((v) => canonicalize(v === undefined ? null : v)).join(",")}]`;
  }

  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalize(v)}`).join(",")}}`;
}
