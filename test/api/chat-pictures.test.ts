import { describe, expect, test } from "bun:test";
import { picturesSaid } from "@api/chat-actions.ts";

/**
 * The reply says plainly what a run will do with the pictures the message
 * carried. run_mxkcsqwb said nothing, then spent seventeen minutes generating
 * ten images beside the five it had been given.
 */
describe("picturesSaid", () => {
  test("5 images attached, no count asked", () => {
    expect(picturesSaid(["a.png", "b.jpg", "c.webp", "d.avif", "e.jpeg"])).toBe("using your 5 images, generating 0");
  });

  test("asked for more than attached: the difference is generated", () => {
    expect(picturesSaid(["a.png", "b.png"], 6)).toBe("using your 2 images, generating 4");
  });

  test("one image reads as one", () => {
    expect(picturesSaid(["a.png"], 1)).toBe("using your 1 image, generating 0");
  });

  test("audio and video are not pictures", () => {
    expect(picturesSaid(["bed.wav", "a.PNG", "clip.mp4"])).toBe("using your 1 image, generating 0");
  });

  test("no pictures: nothing to say", () => {
    expect(picturesSaid([])).toBeUndefined();
    expect(picturesSaid(["bed.wav"])).toBeUndefined();
  });
});
