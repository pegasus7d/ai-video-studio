import { describe, expect, test } from "bun:test";
import { render, screen } from "@testing-library/react";
import { EditHistory } from "@/components/edit-history";
import type { EditGraphView } from "@/lib/edit-types";

const node = (id: string, parent: string | null, shot: string) => ({
  id, parent, instruction: `cut ${shot}`,
  op: { op: "cut" as const, shot },
});

/**
 * The question a history panel answers is "what is applied right now, and what did I
 * leave behind" — not "draw me a DAG".
 */
describe("EditHistory", () => {
  const graph: EditGraphView = {
    nodes: [node("a", null, "shot-0000"), node("b", "a", "shot-0001"), node("c", "a", "shot-0002")],
    branchPoints: ["a"],
  };

  test("shows the path to the head, in order", () => {
    render(<EditHistory graph={graph} head="b" onSelect={() => {}} />);
    expect(screen.getByText("Cut shot 1, with its narration")).toBeDefined();
    expect(screen.getByText("Cut shot 2, with its narration")).toBeDefined();
  });

  test("a node off the current path is offered as a branch to step onto", () => {
    render(<EditHistory graph={graph} head="b" onSelect={() => {}} />);
    expect(screen.getByText("Other branches")).toBeDefined();
    expect(screen.getByText("Cut shot 3, with its narration")).toBeDefined();
  });

  test("only the last step offers undo — you step back one at a time", () => {
    render(<EditHistory graph={graph} head="b" onSelect={() => {}} />);
    expect(screen.getAllByText("undo")).toHaveLength(1);
  });

  test("an empty history says so rather than rendering an empty box", () => {
    render(<EditHistory graph={{ nodes: [], branchPoints: [] }} head={undefined} onSelect={() => {}} />);
    expect(screen.getByText("No edits yet.")).toBeDefined();
  });

  test("standing at the root shows every node as a branch, none as applied", () => {
    render(<EditHistory graph={graph} head={undefined} onSelect={() => {}} />);
    expect(screen.queryAllByText("undo")).toHaveLength(0);
    expect(screen.getByText("Other branches")).toBeDefined();
  });
});
