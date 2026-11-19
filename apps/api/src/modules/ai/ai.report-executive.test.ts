import assert from "node:assert/strict";
import test from "node:test";
import type { AiDailyReport } from "@scalyns/api-contracts";
import { buildExecutiveReport, executiveKpis } from "./ai.report-executive.js";
import { renderAiReportPdf } from "./ai.report-pdf.js";

function report(size: number): AiDailyReport {
  return {
    id: "c82b8857-90cd-487b-b569-b52123253103", ruleId: "rule", ruleName: "Recipe", name: "Team", model: "deepseek-chat", locale: "pt-BR", timezone: "America/New_York", from: "2026-11-01", to: "2026-11-05", state: "partial", totalItems: size, processedItems: size, failedItems: 0,
    metrics: { messages: 1000, inboundMessages: 500, outboundMessages: 500, calls: 300, answeredCalls: 200, missedCalls: 10, conversations: size, externalContacts: size, dialogueContacts: 42, awaitingTeam: 5, awaitingCustomer: 8, salesOutcomes: { customer_issue: 3, service_booked: 7 }, byChannel: Array.from({ length: 60 }, (_, index) => ({ id: String(index), label: "Channel", messages: 50, calls: 50, missedCalls: 0 })), services: [],
      business: { newLeads: 31, reactivatedLeads: 2, wonLeads: 5, returningCustomers: 15, completedServices: 20, bySource: [{ source: "google_local_services", arrivals: 29, newLeads: 27, wonLeads: 5 }], policyVersion: "customer-cycle-v1", timezone: "America/New_York", asOf: "2026-11-05T20:00:00Z", unknownDates: 3 } },
    coverage: { syncComplete: false, lastSyncAt: null, warnings: ["partial"], transcriptsAvailable: 100, unavailableCalls: 4, analyzedChunks: 300 }, narrative: { executiveSummary: "A equipe teve um período ativo, com oportunidades comerciais e demandas de atendimento que merecem acompanhamento.", sections: [{ title: "Sales", points: Array.from({ length: size }, () => ({ text: "TECHNICAL_ONLY_DETAIL +15005550007 sms:internal " + "literal details ".repeat(150), itemIds: ["private-item"] })) }] },
    errorCode: null, createdAt: "2026-11-05T20:00:00Z", completedAt: "2026-11-05T20:10:00Z", archivedAt: null, usage: { requests: 80, totalTokens: 291773, heldTokens: 0, unknownRequests: 0 }, items: [], actions: [],
  };
}

test("executive output aggregates business insights and never copies the technical record-by-record sections", () => {
  const input = report(500), result = buildExecutiveReport(input);
  assert.equal(result.version, 2);
  assert.ok(result.strengths.length <= 3 && result.attention.length <= 3 && result.improve.length <= 4);
  assert.ok(result.overview.split(/\s+/).length <= 110);
  assert.ok(!JSON.stringify(result).includes("TECHNICAL_ONLY_DETAIL"));
  assert.ok(!JSON.stringify(result).includes("+15005550007"));
  assert.equal(executiveKpis(input.metrics, "pt-BR")[0]!.value, 31);
  assert.equal(executiveKpis(input.metrics, "pt-BR")[2]!.value, 5);
  assert.ok(result.coverageNote);
});

test("the downloadable team PDF remains exactly two pages with 68 or 500 technical findings", async () => {
  for (const size of [68, 500]) {
    const buffer = await renderAiReportPdf(report(size), "https://crm.example.test");
    assert.equal(buffer.subarray(0, 4).toString(), "%PDF");
    assert.equal((buffer.toString("latin1").match(/\/Type \/Page\b/g) ?? []).length, 2);
    assert.ok(buffer.length < 70_000);
  }
});

test("legacy literal summaries and model-invented KPI numbers do not override the business snapshot", () => {
  const input = report(68);
  input.narrative = { executiveSummary: "999 leads, 888 wins: +15005550007 sms:internal c82b8857-90cd-487b-b569-b52123253103", sections: [{ title: "Pontos fortes", points: [{ text: "999 wins were recorded.", itemIds: [] }] }] };
  const result = buildExecutiveReport(input);
  assert.ok(result.overview.includes("31 ciclos"));
  assert.ok(!JSON.stringify(result).includes("999"));
  assert.ok(!JSON.stringify(result).includes("+15005550007"));
  input.narrative = { executiveSummary: "Amelia Ng requested an individual follow-up.", sections: [{ title: "Pontos de atenção", points: [{ text: "Call Amelia Ng about the cleaning.", itemIds: [] }] }] };
  assert.ok(!JSON.stringify(buildExecutiveReport(input, 1, ["Amelia Ng"])).includes("Amelia Ng"));
});
