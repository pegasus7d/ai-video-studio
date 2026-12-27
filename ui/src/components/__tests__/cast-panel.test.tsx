import { afterEach, describe, expect, test } from "bun:test";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { CastPanel, CastTurn } from "@/components/cast-panel";

/** Who speaks as whom: closed until asked for, one row a character, saved into the series. */
const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });
const view = (hi = "Nakul") => ({
  series: [{ id: "juno-and-pim", rows: [{ who: "Juno", voices: { en: "af_bella", hi: "Ishwari" }, style: "" }, { who: "Pim", voices: { en: "af_sky", hi }, style: "" }, { who: "Narrator", voices: {}, style: "" }], problems: hi === "Ishwari" ? { hi: "Juno and Pim have the same voice (Ishwari). Give one of them another in Cast." } : {} }],
  voices: [{ id: "Ishwari", name: "Ishwari", says: "woman, chatty", language: "hi" }, { id: "Nakul", name: "Nakul", says: "young man, bright", language: "hi" }, { id: "af_sky", name: "Sky", says: "woman", language: "en" }, { id: "af_bella", name: "Bella", says: "woman", language: "en" }],
});
const serve = (answer: (url: string, body?: unknown) => Response) => {
  const calls: Array<{ url: string; body?: unknown }> = [];
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    const body = init?.body === undefined ? undefined : JSON.parse(String(init.body)) as unknown;
    calls.push({ url: String(url), body });
    return answer(String(url), body);
  }) as unknown as typeof fetch;
  return calls;
};
const open = async () => { render(<CastPanel version={0} />); fireEvent.click(screen.getByText("Cast")); await screen.findByLabelText("Pim's voice"); };

describe("the cast panel", () => {
  test("closed by default: one button, nothing asked for", () => {
    const calls = serve(() => Response.json(view()));
    render(<CastPanel version={0} />);
    expect(screen.queryByLabelText("Pim's voice")).toBeNull();
    expect(calls).toEqual([]);
  });
  test("a row a character, voices of the chosen language in plain words, no tool names", async () => {
    serve(() => Response.json(view()));
    await open();
    expect((screen.getByLabelText("Pim's voice") as HTMLSelectElement).value).toBe("Nakul");
    expect(screen.getByLabelText("Narrator's voice")).toBeTruthy();
    expect(document.body.textContent).toContain("Nakul — young man, bright");
    expect(document.body.textContent).not.toMatch(/kokoro|maya|af_sky/iu);
    fireEvent.click(screen.getByText("English"));
    expect((screen.getByLabelText("Pim's voice") as HTMLSelectElement).value).toBe("af_sky");
  });
  test("Save sends only what changed, and a clash is said", async () => {
    const calls = serve((_u, body) => Response.json(view(body === undefined ? "Nakul" : "Ishwari")));
    await open();
    fireEvent.change(screen.getByLabelText("Pim's voice"), { target: { value: "Ishwari" } });
    fireEvent.click(screen.getByLabelText("Save Pim"));
    await screen.findByText(/have the same voice/u);
    expect(calls.filter((c) => c.body !== undefined)).toEqual([{ url: "/api/cast/juno-and-pim", body: { who: "Pim", voice: "Ishwari" } }]);
  });
  test("play sample asks for that voice in that style; a refusal is shown in words", async () => {
    const calls = serve((u) => (u.includes("sample") ? Response.json({ error: "A film is being made. Play this once it is done." }, { status: 409 }) : Response.json(view())));
    await open();
    fireEvent.change(screen.getByLabelText("Pim's style"), { target: { value: "very eerie" } });
    fireEvent.click(screen.getByLabelText("Play a sample of Pim"));
    await screen.findByText("A film is being made. Play this once it is done.");
    expect(calls.at(-1)!.url).toBe("/api/cast/sample?voice=Nakul&style=very+eerie");
  });
});

test("the chat's answer is one line and a sample to play", async () => {
  const calls = serve(() => Response.json({ error: "no" }, { status: 409 }));
  render(<CastTurn says="Pim now speaks as Vasant." voice="Vasant" style="" />);
  expect(screen.getByText("Pim now speaks as Vasant.")).toBeTruthy();
  expect(calls).toEqual([]);
  fireEvent.click(screen.getByText("Play sample"));
  await waitFor(() => expect(calls[0]?.url).toBe("/api/cast/sample?voice=Vasant&style="));
});
