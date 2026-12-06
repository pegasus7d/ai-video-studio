import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { afterEach } from "bun:test";

// Register BEFORE testing-library loads: it reads document at import time, and
// importing it first leaves every query pointed at a DOM that did not exist yet.
GlobalRegistrator.register();

const { cleanup } = await import("@testing-library/react");

/**
 * bun:test has no auto-cleanup, so each render stays in document.body and the next
 * getByText finds the previous test's copy too. The symptom is "Found multiple
 * elements", which reads like a component bug and is not one.
 */
afterEach(cleanup);
