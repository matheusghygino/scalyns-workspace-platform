import assert from "node:assert/strict";
import test from "node:test";

test("compatible providers use the configured free model defaults and parse JSON responses", async () => {
  process.env.DATABASE_URL ??= "postgresql://test:test@localhost/test";
  const { compatibleBody, compatibleModels, requestCompatible } =
    await import("./compatible.provider.js");
  assert.equal(compatibleModels.groq, "openai/gpt-oss-20b");
  assert.equal(compatibleModels.openrouter, "openai/gpt-oss-20b:free");
  const body = compatibleBody({ analysisGoal: "test" }, compatibleModels.openrouter);
  assert.equal(body.response_format?.type, "json_object");
  assert.equal(body.model, compatibleModels.openrouter);

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    Response.json(
      {
        choices: [{ message: { content: '{"outcome":"new_lead"}' } }],
        usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 },
      },
      { headers: { "x-request-id": "synthetic-compatible-request" } },
    );
  try {
    const result = await requestCompatible("openrouter", "synthetic-key", body);
    assert.deepEqual(result.result, { outcome: "new_lead" });
    assert.equal(result.usage?.totalTokens, 5);
    assert.equal(result.providerRequestId, "synthetic-compatible-request");
  } finally {
    globalThis.fetch = originalFetch;
  }
});
