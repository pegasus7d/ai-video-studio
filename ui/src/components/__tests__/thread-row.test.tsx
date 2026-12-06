import { describe, expect, test } from "bun:test";
import { fireEvent, render, screen } from "@testing-library/react";
import { ThreadRow } from "@/components/thread-row";

/**
 * One row of the rail, and the two things a person must be able to do to it.
 *
 * The rail titles a conversation from the first thing asked, which is a good guess
 * and only a guess — "make a video about the Antikythera mechanism and" is what
 * sixty characters of a sentence looks like. So: rename. And a rail that only ever
 * grows is a rail nobody can read. So: delete.
 */
/**
 * Radix opens a menu on POINTER DOWN, not click — the press, not the release, so
 * the menu is already there when you lift the finger. A test that clicks the
 * trigger therefore tests nothing, which is how this file first went green
 * against a menu that never opened.
 */
const openMenu = (): void => {
  fireEvent.pointerDown(
    screen.getByLabelText("Conversation options"),
    { button: 0, ctrlKey: false },
  );
};

const row = (over: Partial<Parameters<typeof ThreadRow>[0]> = {}) => (
  <ThreadRow
    thread={{ id: "thr_1", title: "the Antikythera mechanism", updatedAt: 0 }}
    active={false}
    onPick={() => undefined}
    onRename={() => undefined}
    onDelete={() => undefined}
    {...over}
  />
);

describe("ThreadRow", () => {
  test("shows the title, which is what a person recognises", () => {
    render(row());
    expect(screen.getByText("the Antikythera mechanism")).toBeDefined();
  });

  test("an untitled conversation reads as one, not as an empty row", () => {
    render(row({ thread: { id: "thr_1", title: "", updatedAt: 0 } }));
    expect(screen.getByText("New video")).toBeDefined();
  });

  test("clicking it opens that conversation", () => {
    let picked = "";
    render(row({ onPick: (id: string) => { picked = id; } }));
    fireEvent.click(screen.getByText("the Antikythera mechanism"));
    expect(picked).toBe("thr_1");
  });
});

describe("delete", () => {
  test("asks before it deletes — a misclick in the rail has no undo", () => {
    let deleted = "";
    render(row({ onDelete: (id: string) => { deleted = id; } }));
    openMenu();
    fireEvent.click(screen.getByText("Delete"));
    expect(deleted).toBe("");
    expect(screen.getByText("Delete this?")).toBeDefined();
  });

  test("and deletes on the second press", () => {
    let deleted = "";
    render(row({ onDelete: (id: string) => { deleted = id; } }));
    openMenu();
    fireEvent.click(screen.getByText("Delete"));
    fireEvent.click(screen.getByText("Delete this?"));
    expect(deleted).toBe("thr_1");
  });

  test("opening the row does not happen while the menu is open", () => {
    // The menu sits inside the row; a click reaching both would open the
    // conversation you were about to delete.
    let picked = "";
    render(row({ onPick: (id: string) => { picked = id; } }));
    openMenu();
    expect(picked).toBe("");
  });
});

describe("rename", () => {
  test("seeds the box with the current title, because most renames are edits", () => {
    render(row());
    openMenu();
    fireEvent.click(screen.getByText("Rename"));
    expect((screen.getByLabelText("New title") as HTMLInputElement).value)
      .toBe("the Antikythera mechanism");
  });

  test("Enter commits the new title", () => {
    let renamed = "";
    render(row({ onRename: (_id: string, title: string) => { renamed = title; } }));
    openMenu();
    fireEvent.click(screen.getByText("Rename"));
    const box = screen.getByLabelText("New title");
    fireEvent.change(box, { target: { value: "Antikythera" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(renamed).toBe("Antikythera");
  });

  test("Escape leaves the title alone", () => {
    let renamed = "untouched";
    render(row({ onRename: (_id: string, title: string) => { renamed = title; } }));
    openMenu();
    fireEvent.click(screen.getByText("Rename"));
    const box = screen.getByLabelText("New title");
    fireEvent.change(box, { target: { value: "nope" } });
    fireEvent.keyDown(box, { key: "Escape" });
    expect(renamed).toBe("untouched");
    expect(screen.getByText("the Antikythera mechanism")).toBeDefined();
  });

  test("a blank title is not a rename", () => {
    let renamed = "untouched";
    render(row({ onRename: (_id: string, title: string) => { renamed = title; } }));
    openMenu();
    fireEvent.click(screen.getByText("Rename"));
    const box = screen.getByLabelText("New title");
    fireEvent.change(box, { target: { value: "   " } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(renamed).toBe("untouched");
  });
});
