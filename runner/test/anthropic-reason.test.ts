import { describe, expect, it } from "vitest";
import { claudeCodeDriver } from "../src/harness/drivers/claude-code.js";
import { plainReason } from "../src/work/reasons.js";
import type { ResolvedHarness } from "../src/harness/types.js";

const resolved = { auth: "api_key", authSecret: "sk-ant-test-key-not-real", label: "Anthropic (API key)" } as unknown as ResolvedHarness;
const ask = (fetchImpl: typeof fetch): Promise<string> =>
  claudeCodeDriver.runOneShot(resolved, { model: "m", systemPrompt: "s", userPrompt: "p", fetchImpl });

describe("when the model service says no", () => {
  it("keeps the reason it gave, so a person can act on it", async () => {
    const err = await ask(async () => new Response(JSON.stringify({ error: { type: "invalid_request_error", message: "Your credit balance is too low to access the Anthropic API." } }), { status: 400 })).catch((e: Error) => e);
    expect((err as Error).message).toContain("HTTP 400: Your credit balance is too low");
    expect(plainReason(err).reason).toContain("credit balance is too low");
  });
  it("still reports the number when the body is not readable", async () => {
    const err = await ask(async () => new Response("<html>bad gateway</html>", { status: 502 })).catch((e: Error) => e);
    expect((err as Error).message).toBe("Anthropic Messages API failed with HTTP 502");
  });
});
