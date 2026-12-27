import { beforeEach, describe, expect, test } from "bun:test";
import { act, renderHook } from "@testing-library/react";
import { openWorkflow, useAsked, useWorkflowOpen, workflowSaid } from "@/lib/workflow-open";

/** Owner, 2026-12-27: the start page is the chat alone. The workflow opens on its button, on a film starting, or on being asked. */
type Run = { runId: string; status: string };
const hook = (run?: Run, start = false) =>
  renderHook((p: { run: Run | undefined; start: boolean }) => useWorkflowOpen(p.run, p.start), { initialProps: { run, start } });
// The choice lives as long as the page does: put it back to closed, as a page that has just loaded has it.
beforeEach(() => { localStorage.clear(); const h = hook(); act(() => h.result.current.set(false)); h.unmount(); });

describe("useWorkflowOpen", () => {
  test("a page that has just loaded shows it closed, even where an older version left it open in this browser", () => {
    localStorage.setItem("avs.workflow.open", "1");
    expect(hook().result.current.open).toBe(false);
  });
  test("the start page is the chat alone: going back to it closes the panel, and its button still opens it there", () => {
    const h = hook(undefined, false);
    act(() => h.result.current.set(true));
    h.rerender({ run: undefined, start: true });
    expect(h.result.current.open).toBe(false);
    expect(hook(undefined, true).result.current.open).toBe(false);
    act(() => h.result.current.set(true));
    expect(h.result.current.open).toBe(true);
  });
  test("closed until somebody opens it, and the choice is kept while the page is open", () => {
    const first = hook();
    expect(first.result.current.open).toBe(false);
    act(() => first.result.current.set(true));
    expect(first.result.current.open).toBe(true);
    expect(hook().result.current.open).toBe(true);
    act(() => first.result.current.set(false));
    expect(hook().result.current.open).toBe(false);
  });
  test("it opens by itself when a film starts running, once: closing it during the film keeps it closed", () => {
    const h = hook();
    h.rerender({ run: { runId: "run_a", status: "running" }, start: false });
    expect(h.result.current.open).toBe(true);
    act(() => h.result.current.set(false));
    h.rerender({ run: { runId: "run_a", status: "running" }, start: false });
    expect(h.result.current.open).toBe(false);
    h.rerender({ run: { runId: "run_b", status: "running" }, start: false });
    expect(h.result.current.open).toBe(true);
  });
  test("a film that is already finished does not open it", () => {
    expect(hook({ runId: "run_a", status: "done" }).result.current.open).toBe(false);
  });
  test("the chat opens and closes it", () => {
    const h = hook();
    act(() => { expect(workflowSaid("show the workflow")).toBe(true); });
    expect(h.result.current.open).toBe(true);
    act(() => { expect(workflowSaid("Hide the workflow.")).toBe(true); });
    expect(h.result.current.open).toBe(false);
    expect(workflowSaid("make a video about workflows")).toBe(false);
  });
  test("a film can ask for its own steps, on one card; closing the panel or a new film forgets it", () => {
    const panel = hook();
    const asked = renderHook((id: string) => useAsked(id), { initialProps: "run_b" });
    act(() => openWorkflow(true, { runId: "run_a", step: "video" }));
    expect(panel.result.current.open).toBe(true);
    expect(asked.result.current).toEqual({ runId: "run_a", step: "video" });
    act(() => openWorkflow(false));
    expect(panel.result.current.open).toBe(false);
    expect(asked.result.current).toBeUndefined();
    act(() => openWorkflow(true, { runId: "run_a", step: "video" }));
    asked.rerender("run_c");
    expect(asked.result.current).toBeUndefined();
  });
});
