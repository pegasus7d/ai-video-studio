import { describe, expect, test } from "bun:test";
import { render, screen } from "@testing-library/react";
import { ChatTurn } from "@/components/chat-turn";

/**
 * A file travels WITH the message that used it.
 *
 * They were left sitting in the composer after sending, which reads as "still
 * waiting to be attached" — the composer is where pending things live. Every chat
 * app consumes an attachment on send and shows it inside the sent message, and
 * this one must too, because here it is load-bearing: the files that went with a
 * message are the images that run was made from, so the message is the only honest
 * record of what produced the video.
 */
describe("a message that carried files", () => {
  test("names them inside the message, not in the composer", () => {
    render(<ChatTurn turn={{
      role: "you",
      text: "make a video about Peter",
      attachments: [
        { name: "peter-parker.jpg", kind: "image", bytes: 2048 },
        { name: "bed.wav", kind: "audio", bytes: 4096 },
      ],
    }} />);
    expect(screen.getByText("peter-parker.jpg")).toBeDefined();
    expect(screen.getByText("bed.wav")).toBeDefined();
  });

  test("still shows what was typed", () => {
    render(<ChatTurn turn={{
      role: "you", text: "make a video about Peter",
      attachments: [{ name: "a.png", kind: "image", bytes: 1 }],
    }} />);
    expect(screen.getByText("make a video about Peter")).toBeDefined();
  });

  test("a message with no files looks exactly as it did", () => {
    const { container } = render(<ChatTurn turn={{ role: "you", text: "render it" }} />);
    expect(screen.getByText("render it")).toBeDefined();
    expect(container.querySelector("[data-message-files]")).toBeNull();
  });
});

describe("an attached image", () => {
  test("is shown as a picture of itself, not only its name", () => {
    const { container } = render(<ChatTurn threadId="thr_1" turn={{
      role: "you", text: "animate these",
      attachments: [{ name: "a b.png", kind: "image", bytes: 1 }, { name: "bed.wav", kind: "audio", bytes: 1 }],
    }} />);
    const img = container.querySelector("img");
    expect(img?.getAttribute("src")).toBe("/api/threads/thr_1/uploads/a%20b.png/raw");
    expect(img?.getAttribute("alt")).toBe("a b.png");
    expect(screen.getByText("bed.wav")).toBeDefined();
  });
});
