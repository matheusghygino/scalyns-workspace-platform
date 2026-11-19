/** A customer's commercial outcome and its operational stage are independent. */
export function statusForPipelineStage(stage: { type: string }, pipeline: { purpose: string }) {
  if (stage.type === "lost" || stage.type === "archived") return stage.type;
  return pipeline.purpose === "customers" || stage.type === "won" ? "won" : "open";
}
export function isOperationalLead(lead: { status: string; recordKind?: string; commercialFrozenAt?: unknown }) {
  return lead.status === "open" || lead.status === "won" && (lead.recordKind === "customer" || Boolean(lead.commercialFrozenAt));
}
