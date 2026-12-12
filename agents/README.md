# agents/

An agent's instruction is its source code, so it lives here as markdown rather than
as a string literal in `src/`.

The reason is measured, not aesthetic. The same model on the same twenty sentences
scored 30%, 15% and 85% across three wordings of one instruction
(`docs/experiments.md`). Behaviour that swings that far on an edit belongs in a file
a person can read, review and diff — and must be hashed into `artifactId` so editing
it invalidates the artifacts the old wording produced.

One folder per agent, named for its id:

```
agents/<id>/AGENT.md        front matter + "# System" and "# User"
           references/*.md  long detail, concatenated into the system instruction
                            (all of `references:`; a `scopes:` table adds some per turn scope)
           rules/*.md       GENERATED from the code that enforces them (slice A1)
           eval/cases.yaml  the corpus that decides whether this agent is allowed out (A2)
```

**The system half is the standing character and the rules.** It may interpolate only
`run`-scoped variables. **The user half is this turn's data.** A system instruction
with turn data in it cannot be compared between two runs, which is the one question
worth asking of a prompt, so `compose()` refuses it.

Today these two packs hold the prompts the Ollama providers have always used, to the
byte — `test/providers/prompt-migration.test.ts` fails if a character changes. That
test is slice A0's whole promise: moving a prompt out of code must not change a
single frame. It will be relaxed deliberately, by a slice that has an eval to prove
the change is an improvement.

## The hash is the point

A pack's hash covers `AGENT.md` and every reference it names, and the providers
that use one return it from `Provider.identity()`, which is folded into
`paramsHash` and so into `artifactId`. Editing an instruction therefore invalidates
the artifacts the old wording produced.

Without that, editing a prompt would silently reuse work made by a wording that no
longer exists. This repo shipped exactly that bug once: `hybrid/photo-or-generate`
changed which image a beat got, its `meta.version` stayed at 1.0.0, and the
duplicate face survived the fix that removed it.

`bun run agents:check` is a gate. It rejects a turn variable in a system
instruction, a variable used but not declared or declared and not used, a missing
reference, and the YAML comma that silently becomes a second key — which is how
the first pack written here failed to load.

`bun run conventions` rejects a new system instruction written into `src/`.

## Snippets

A template has no conditionals: a template with logic is code that nothing tests.
But some instructions have a real switch in them — the shot designer's no-faces
rule is in or out depending on whether the run supplies its own portraits. The TEXT
goes in `snippets`, where it is reviewed and hashed; the CHOICE stays in TypeScript,
where a test can reach it.

See `docs/plans/01-agents.md`.
