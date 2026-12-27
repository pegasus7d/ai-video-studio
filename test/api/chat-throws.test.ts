import { expect, test } from "bun:test";
import { threw } from "@api/chat-actions.ts";

/** A throw was a bare 500: nothing kept in the chat, so the message sat there with no answer. */
test("a request that throws is answered as a refusal with its reason", () => {
  expect(threw(new Error("disk full"))).toEqual({ status: 400, body: { kind: "refused", reason: "That did not start: disk full" } });
});
