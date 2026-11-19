import assert from "node:assert/strict";
import test from "node:test";
import type { AiReportFact, AiSource } from "@scalyns/api-contracts";
import { reportSourceChunks, splitReportSources, validateReportFact, validateReportNarrative } from "./ai.report-model.js";
import { modelAllowedForProvider, reportModelFallbacks } from "./ai.validators.js";
import { parseDeepSeekJson } from "./ai.report-json.js";

const source = (id: string, text: string): AiSource => ({ id, resourceId: id, kind: "sms", text, occurredAt: "2026-11-03T16:00:00Z", speaker: "external" });
test("report chunking retains every message and long transcript segment without cutting surrogate pairs", () => {
  const input = [source("one", "AðŸ™‚B".repeat(8000)), ...Array.from({ length: 80 }, (_, index) => source(`message-${index}`, `Message ${index}: ${"customer text ".repeat(100)}`))];
  const parts = splitReportSources(input);
  assert.equal(parts.filter((part) => part.resourceId === "one").map((part) => part.text).join(""), input[0]!.text);
  const chunks = reportSourceChunks(input);
  for (const chunk of chunks) assert.ok(chunk.reduce((sum, part) => sum + part.text.length, 0) <= 16000);
  assert.equal(chunks.flat().reduce((sum, part) => sum + part.text.length, 0), input.reduce((sum, part) => sum + part.text.length, 0));
  assert.equal(new Set(chunks.flat().filter((part) => part.id.startsWith("message-")).map((part) => part.id)).size, 80);
  assert.ok(parts.every((part) => !/[\uD800-\uDBFF]$/.test(part.text)));
});

test("report facts reject invented quotes and unsupported action evidence", () => {
  const sources = [source("sms:one", "Please call me tomorrow to discuss the quote.")];
  const fact: AiReportFact = { summary: "A call was requested.", area: "sales", topics: ["Quote"], dialogue: false, waitingFor: "team", outcomes: ["follow_up"], criticalPoints: [], evidence: [{ sourceId: "sms:one", quote: "Please call me tomorrow" }], fields: [], actions: [{ kind: "activity", intent: "call_customer", title: "Call customer", description: "Call about the quote requested by the customer.", priority: "normal", dueAt: null, evidenceIds: ["sms:one"] }] };
  assert.deepEqual(validateReportFact(fact, sources), fact);
  assert.throws(() => validateReportFact({ ...fact, evidence: [{ sourceId: "sms:one", quote: "The quote was accepted." }] }, sources), /ai_evidence_invalid/);
  assert.deepEqual(validateReportFact({ ...fact, actions: [{ ...fact.actions[0], evidenceIds: ["unavailable"] }] }, sources).actions, []);
});

test("DeepSeek-style report output is normalized and evidence is remapped or dropped safely", () => {
  const sources = [source("sms:one", "Please call me tomorrow to discuss the quote."), { ...source("call:two", "The Google subscriber you have called is not available."), kind: "transcript" as const }];
  const value = {
    summary: "A quotation follow-up is needed.", area: "sales", topics: "Quote", dialogue: "true", waitingFor: "team", outcomes: ["follow_up", "not-a-real-outcome"],
    extraTopLevel: true,
    criticalPoints: [{ text: "The customer asked for a call.", priority: "urgent", evidenceIds: ["sms:one", "missing"] }],
    evidence: [{ sourceId: "wrong-source", quote: "The Google subscriber you have called is not available." }, { sourceId: "sms:one", quote: "quote that was never written" }, { sourceId: "sms:one", quote: "Please call me tomorrow" }],
    fields: null,
    actions: [
      { kind: "activity", intent: "call_customer", title: "Call customer", description: "Call the customer about the quote.", priority: "weird", dueAt: "not-a-date", evidenceIds: ["missing"] },
      { kind: "unknown", intent: "other", title: "Drop me", description: "This action has an invalid kind.", priority: "normal", dueAt: null, evidenceIds: ["sms:one"] },
    ],
  };
  const fact = validateReportFact(value, sources);
  assert.equal(fact.area, "sales"); assert.equal(fact.dialogue, true); assert.deepEqual(fact.topics, ["Quote"]); assert.deepEqual(fact.outcomes, ["follow_up"]);
  assert.deepEqual(fact.evidence, [{ sourceId: "call:two", quote: "The Google subscriber you have called is not available." }, { sourceId: "sms:one", quote: "Please call me tomorrow" }]);
  assert.deepEqual(fact.fields, []); assert.deepEqual(fact.actions, []);
  assert.deepEqual(fact.criticalPoints[0]?.evidenceIds, ["sms:one"]);
});

test("DeepSeek-style narrative strips extra keys and drops unsupported item ids", () => {
  const id = "93c35f9b-b1f6-4435-9201-95331ede2948";
  const narrative = validateReportNarrative({ executiveSummary: "Summary.", extra: true, sections: [{ title: "Sales", extra: 1, points: [{ text: "Valid", itemIds: [id, "missing"] }, { text: "Invalid", itemIds: ["missing"] }] }] }, new Set([id]));
  assert.deepEqual(narrative, { executiveSummary: "Summary.", sections: [{ title: "Sales", points: [{ text: "Valid", itemIds: [id] }] }] });
});

test("DeepSeek JSON parser accepts fenced or prose-wrapped JSON", () => {
  assert.deepEqual(parseDeepSeekJson('```json\n{"ok":true}\n```'), { ok: true });
  assert.deepEqual(parseDeepSeekJson('Here is the result: {"ok":1} Thanks.'), { ok: 1 });
  assert.equal(parseDeepSeekJson("not json"), null);
});

test("executive report sections may cite only findings supplied to the consolidation request", () => {
  const id = "93c35f9b-b1f6-4435-9201-95331ede2948";
  const result = { executiveSummary: "Follow-ups require attention.", sections: [{ title: "Sales", points: [{ text: "Return the requested call.", itemIds: [id] }] }] };
  assert.deepEqual(validateReportNarrative(result, new Set([id])), result);
  assert.deepEqual(validateReportNarrative(result, new Set()), { executiveSummary: "Follow-ups require attention.", sections: [] });
});

test("Groq report models fall back across the approved catalog and reject another provider's model", () => {
  assert.deepEqual(reportModelFallbacks("groq", "openai/gpt-oss-20b"), ["openai/gpt-oss-20b", "openai/gpt-oss-120b", "qwen/qwen3.8-27b"]);
  assert.deepEqual(reportModelFallbacks("groq", "openai/gpt-oss-120b"), ["openai/gpt-oss-120b", "openai/gpt-oss-20b", "qwen/qwen3.8-27b"]);
  assert.equal(modelAllowedForProvider("groq", "qwen/qwen3.8-27b"), true);
  assert.equal(modelAllowedForProvider("groq", "gpt-5.4-mini-2026-03-17"), false);
  assert.deepEqual(reportModelFallbacks("openai", "gpt-5.4-mini-2026-03-17"), ["gpt-5.4-mini-2026-03-17"]);
});

