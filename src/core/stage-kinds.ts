/**
 * The open stage set. NEVER edit this file to add a stage.
 *
 * Each stage augments `StageKinds` from its own `src/stages/<kind>/schema.ts`, so core
 * stays closed while the set of stages stays open and `route("tts")` is still fully typed.
 * An enum here would make "add a stage" a core edit. See docs/01-architecture.md.
 */
// Intentionally empty: this is the extension point. Each stage adds its kind by
// augmenting this interface from its own schema.ts, which is what keeps core closed
// while the set of stages stays open.
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface StageKinds {}

export type StageKind = keyof StageKinds & string;

export type StageIn<K extends StageKind> = StageKinds[K] extends { in: infer I } ? I : never;
export type StageOut<K extends StageKind> = StageKinds[K] extends { out: infer O } ? O : never;
