/**
 * Enough of JSON Schema to constrain a model's output, and no more.
 *
 * In core because three layers need it and none may import the others: the Ollama
 * client sends it as `format`, `decision.ts` builds one from the tool registry, and
 * a tool's own input is rendered into one for a host agent. It describes a contract,
 * not a daemon.
 */
export type JsonSchema =
  | {
      type: "string" | "number" | "integer" | "boolean";
      description?: string;
      minLength?: number;
      /**
       * A closed set of permitted values.
       *
       * Without it a model cannot be constrained to pick FROM something, which blocks
       * every structured-output plan here: an intent router choosing one of eight
       * kinds, an edit op one of five verbs, a motion preset one of five names.
       * Ollama's `format` has always accepted full JSON Schema — this type was the
       * only thing too narrow to say it.
       */
      enum?: ReadonlyArray<string>;
    }
  | {
      type: "array";
      items: JsonSchema;
      description?: string;
      /**
       * The cap that stops a shotgun. Round one answered "make it punchier" with
       * eleven ops, one per shot, none valid — because nothing stopped it. A
       * sentence asking for restraint is advice; this is a wall the daemon enforces.
       */
      maxItems?: number;
      minItems?: number;
    }
  /** Exactly one of these shapes. `type` is named so a check on it still narrows. */
  | { type?: undefined; anyOf: ReadonlyArray<JsonSchema> }
  | {
      type: "object";
      properties: Readonly<Record<string, JsonSchema>>;
      required?: ReadonlyArray<string>;
      description?: string;
    };
