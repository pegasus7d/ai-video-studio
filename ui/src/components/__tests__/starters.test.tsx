import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Composer, type Attachment } from "@/components/composer";
import { HOME_LINE, starters } from "@/components/starters";

/** The start page shows both halves: what it makes, and what it does to clips you already have. */
afterEach(cleanup);
const clip = (name: string): Attachment => ({ name, kind: "video", bytes: 1 });
const sent: string[] = [];
const box = (attachments: Attachment[] = [], home = true) => render(
  <Composer onSubmit={(t) => sent.push(t)} busy={false} attachments={attachments} below={starters(home)} />);
const field = () => screen.getByRole("textbox") as HTMLTextAreaElement;
const chip = (name: string) => screen.getByRole("button", { name });

describe("the start page", () => {
  test("offers making and editing", () => {
    box();
    for (const name of ["Make a 3D reel", "Make a talking scene", "Join my videos", "Edit a video", "See the frames"]) chip(name);
  });

  test("a chip writes the sentence and sends nothing: a 3D reel costs an hour of GPU, not a stray click", () => {
    box();
    fireEvent.click(chip("Make a 3D reel"));
    expect(field().value).toBe("make a 3D reel: Juno jumps into the foam pit while Pim cheers");
    expect(sent).toEqual([]);
  });

  test("“Join my videos” opens the file picker", () => {
    box();
    let opened = 0;
    screen.getByLabelText<HTMLInputElement>("Attach images, audio or video").click = () => { opened++; };
    fireEvent.click(chip("Join my videos"));
    expect(opened).toBe(1);
  });

  test("“Edit a video” shows what an edit sounds like", () => {
    box();
    fireEvent.click(chip("Edit a video"));
    fireEvent.click(chip("put the second clip first"));
    expect(field().value).toBe("put the second clip first");
  });

  test("the line under the title says where the pictures are made", () => {
    expect(HOME_LINE).toContain("Colab");
    expect(HOME_LINE).not.toContain("nothing leaves");
  });
});

describe("videos attached and nothing typed", () => {
  test("suggests edits, on the start page and in a conversation", () => {
    for (const home of [true, false]) {
      box([clip("a.mp4"), clip("b.mp4")], home);
      expect(screen.queryByRole("button", { name: "Make a 3D reel" })).toBeNull();
      fireEvent.click(chip("join with a crossfade"));
      expect(field().value).toBe("join these with a crossfade");
      expect(screen.queryByRole("button", { name: "trim to 20 s" })).toBeNull();
      cleanup();
    }
  });

  test("one clip has nothing to be joined to; a conversation with no clips has no chips", () => {
    box([clip("a.mp4")]);
    expect(screen.queryByRole("button", { name: "join with a crossfade" })).toBeNull();
    chip("trim to 20 s");
    cleanup();
    box([], false);
    expect(screen.queryByRole("button", { name: "Join my videos" })).toBeNull();
  });
});
