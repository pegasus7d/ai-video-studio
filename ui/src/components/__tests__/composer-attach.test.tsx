import { describe, expect, test } from "bun:test";
import { fireEvent, render, screen } from "@testing-library/react";
import { Composer } from "@/components/composer";

/**
 * Attaching a file in the chat.
 *
 * The point is not "upload works". It is that the image stage matches a beat to a
 * photograph BY ITS FILENAME, so a face called peter-parker.jpg is how a video gets
 * that face in every scene that mentions him. Until now the only way to supply one
 * was to drop it in fixtures/ by hand, which is why every video this project has
 * made has been about Spider-Man or Everest.
 */
const png = (name = "peter-parker.jpg"): File => new File(["x"], name, { type: "image/jpeg" });

const composer = (over: Partial<Parameters<typeof Composer>[0]> = {}) => (
  <Composer
    onSubmit={() => undefined}
    busy={false}
    attachments={[]}
    onAttach={() => undefined}
    onDetach={() => undefined}
    {...over}
  />
);

describe("picking files", () => {
  test("offers a file picker that accepts what the pipeline can use", () => {
    render(composer());
    const input = screen.getByLabelText("Attach images, audio or video") as HTMLInputElement;
    expect(input.accept).toContain("image/*");
    expect(input.accept).toContain("audio/*");
    expect(input.accept).toContain("video/*");
    expect(input.multiple).toBe(true);
  });

  test("choosing files hands them up, where they can be uploaded", () => {
    let got: File[] = [];
    render(composer({ onAttach: (files: File[]) => { got = files; } }));
    const input = screen.getByLabelText("Attach images, audio or video");
    fireEvent.change(input, { target: { files: [png("mj.jpg"), png("peter.jpg")] } });
    expect(got.map((f) => f.name)).toEqual(["mj.jpg", "peter.jpg"]);
  });

  test("dropping files on the composer is the same as choosing them", () => {
    // Dragging a face onto the box is what people try first.
    let got: File[] = [];
    render(composer({ onAttach: (files: File[]) => { got = files; } }));
    fireEvent.drop(screen.getByRole("textbox"), { dataTransfer: { files: [png()] } });
    expect(got.map((f) => f.name)).toEqual(["peter-parker.jpg"]);
  });
});

describe("what is attached", () => {
  test("is shown by name, because the name is what decides the shot", () => {
    render(composer({
      attachments: [{ name: "peter-parker.jpg", kind: "image", bytes: 2048 }],
    }));
    expect(screen.getByText("peter-parker.jpg")).toBeDefined();
  });

  test("shows its size, so a 40 MB drag is obvious before a render starts", () => {
    render(composer({ attachments: [{ name: "bed.wav", kind: "audio", bytes: 2 * 1024 * 1024 }] }));
    expect(screen.getByText("2.0 MB")).toBeDefined();
  });

  test("can be taken off again", () => {
    let detached = "";
    render(composer({
      attachments: [{ name: "peter-parker.jpg", kind: "image", bytes: 10 }],
      onDetach: (name: string) => { detached = name; },
    }));
    fireEvent.click(screen.getByLabelText("Remove peter-parker.jpg"));
    expect(detached).toBe("peter-parker.jpg");
  });

  test("nothing attached shows no chip row at all", () => {
    const { container } = render(composer());
    expect(container.querySelector("[data-attachments]")).toBeNull();
  });
});

describe("sending", () => {
  test("still needs words — an attachment alone says nothing about the video", () => {
    let sent = "";
    render(composer({
      attachments: [{ name: "a.png", kind: "image", bytes: 1 }],
      onSubmit: (t: string) => { sent = t; },
    }));
    fireEvent.click(screen.getByLabelText("Send"));
    expect(sent).toBe("");
  });

  test("and sends normally when there are words", () => {
    let sent = "";
    render(composer({ onSubmit: (t: string) => { sent = t; } }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "make a video about Peter" } });
    fireEvent.click(screen.getByLabelText("Send"));
    expect(sent).toBe("make a video about Peter");
  });
});
