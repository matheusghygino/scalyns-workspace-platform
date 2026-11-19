import assert from "node:assert/strict";
import test from "node:test";

test("Google Local Services lead reports parse defensively across documented and nested shapes", async () => {
  process.env.DATABASE_URL ??= "postgresql://postgres:postgres@127.0.0.1:5432/dummy";
  const { parseGoogleLocalServicesResponse } = await import("./google-local-services.provider.js");
  const nested = parseGoogleLocalServicesResponse({
    nextPageToken: "gls-cursor",
    detailedLeadReports: [
      { leadId: "L1", createTime: "2026-10-01T10:00:00Z", contact: { name: "Amelia Ng", phoneNumber: "+15005550007", email: "amelia@example.test" }, leadStatus: "BOOKED", chargeStatus: "CHARGED", serviceType: "cleaning" },
      { leadId: "L2", createTime: "2026-10-02T10:00:00Z", contact: { name: "Bruno", phoneNumber: "+15005550008" }, leadStatus: "NEW" },
    ],
  });
  assert.equal(nested.leads.length, 2);
  assert.equal(nested.nextPageToken, "gls-cursor");
  assert.deepEqual(nested.leads[0], { leadId: "L1", createTime: "2026-10-01T10:00:00Z", contactName: "Amelia Ng", contactPhone: "+15005550007", contactEmail: "amelia@example.test", leadStatus: "BOOKED", serviceType: "cleaning", chargeStatus: "CHARGED" });

  const flat = parseGoogleLocalServicesResponse({
    leadReports: [{ id: "L3", contactName: "Clara", contactPhone: "5550009", status: "DECLINED" }],
  });
  assert.equal(flat.leads[0]!.leadId, "L3");
  assert.equal(flat.leads[0]!.leadStatus, "DECLINED");

  const aliased = parseGoogleLocalServicesResponse({ leads: [{ id: "L4", contactName: "Davi" }] });
  assert.equal(aliased.leads[0]!.leadId, "L4");

  assert.equal(parseGoogleLocalServicesResponse({}).leads.length, 0);
  assert.equal(parseGoogleLocalServicesResponse({ detailedLeadReports: [{ contact: {} }] }).leads.length, 0);
});
