import { runTool } from "@core/tool-run.ts";
import { contextFor as toolContext } from "@api/tool-context.ts";
import generateTool from "@tools/generate.ts";
import proposeEditTool from "@tools/propose_edit.ts";
import type { ShotFacts } from "@shared/edit-parse.ts";

/**
 * What the two staging intents DO, as distinct from how the route answers.
 *
 * Split from `chat.ts` at the 200-line budget on a seam worth having: that file
 * parses a request, keeps the thread's messages and answers over HTTP. This decides
 * what an intent means, which is the part a CLI or a director would want too.
 */
export interface Answered {
  readonly status: 200 | 201 | 202 | 400 | 409;
  readonly body: Record<string, unknown>;
}

export async function doGenerate(opts: {
  topic: string; animated: boolean; images?: number | undefined;
  minutes: number; formatId: string; profileId?: string | undefined;
  sources?: string | undefined; threadId?: string | undefined;
  attachments: ReadonlyArray<string>;
}): Promise<Answered> {
  const ctx = toolContext({
    caller: "chat",
    ...(opts.threadId === undefined
      ? {} : { threadId: opts.threadId, attachments: opts.attachments }),
    ...(opts.profileId === undefined ? {} : { profileId: opts.profileId }),
    formatId: opts.formatId,
    minutes: opts.minutes,
    ...(opts.sources === undefined ? {} : { sources: opts.sources }),
  });
  const res = await runTool(generateTool as never, {
    topic: opts.topic, animated: opts.animated,
    ...(opts.images === undefined ? {} : { images: opts.images }),
  } as never, ctx);
  if (!res.ok) {
    return {
      status: res.code === "busy" ? 409 : 400,
      body: { kind: "refused", error: res.detail, code: res.code },
    };
  }
  return {
    status: 202,
    body: { kind: "run", runId: (res.value as { runId: string }).runId, topic: opts.topic },
  };
}

export async function doStage(opts: {
  runId: string | undefined; shots: ReadonlyArray<ShotFacts>;
  ops: unknown[]; instruction: string; head?: string | undefined;
}): Promise<Answered> {
  const res = await runTool(proposeEditTool as never, {
    run: opts.runId ?? "", facts: opts.shots, ops: opts.ops,
    instruction: opts.instruction,
    ...(opts.head === undefined ? {} : { head: opts.head }),
  } as never, toolContext({ caller: "chat" }));
  if (!res.ok) {
    return { status: 400, body: { kind: "refused", error: res.detail, code: res.code } };
  }
  const v = res.value as { nodes: unknown[]; head: string; described: string[] };
  return {
    status: 201,
    body: { kind: "staged", nodes: v.nodes, head: v.head, described: v.described },
  };
}
