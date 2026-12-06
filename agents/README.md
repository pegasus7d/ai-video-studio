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

See `docs/plans/01-agents.md`.
