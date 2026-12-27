/** What the chat route sends back for one message: a status, and the reply card's payload. */
export interface Answered {
  readonly status: 200 | 201 | 202 | 400 | 409;
  readonly body: Record<string, unknown>;
}
