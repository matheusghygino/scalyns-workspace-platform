// Only capabilities with an implemented consumer are listed here.
export const providerCapabilities: Record<string, string[]> = {
  quo: ["communications.read", "communications.sync", "sms.send", "communications.analyze"],
  openai: ["ai.read", "ai.analyze", "ai.apply", "ai.chat"],
  deepseek: ["ai.read", "ai.analyze", "ai.apply", "ai.chat"],
  groq: ["ai.read", "ai.analyze", "ai.apply", "ai.chat"],
  openrouter: ["ai.read", "ai.analyze", "ai.apply", "ai.chat"],
  gemini: ["ai.chat"],
  jobber: ["jobber.read", "jobber.sync", "jobber.project"],
  slack: ["slack.receive", "slack.notify"],
  google_ads: ["ads.read"],
  google_local_services: ["local_services.read"],
  google_calendar: ["calendar.sync"],
  google_analytics: ["analytics.read"], // Existing legacy consumer; catalog remains coming_soon.
};

export function capabilitiesFor(connectorKey: string): string[] {
  return [...(providerCapabilities[connectorKey] ?? [])];
}

export function consumerCapabilities(connectorKey: string, appKey: string): string[] {
  if (appKey === "crm") return capabilitiesFor(connectorKey);
  if (appKey === "erp" && ["openai", "deepseek", "groq", "openrouter", "gemini"].includes(connectorKey)) return ["ai.chat"];
  return [];
}

/** Legacy job-to-won projection can synchronously run email/Slack/lead.moved effects.
 * Its async adoption waits for the domain outbox; never execute that network path inside a lease transaction.
 */
export function persistentJobberSupport(config: Record<string, unknown>) {
  const ops =
    config.jobberOps && typeof config.jobberOps === "object"
      ? (config.jobberOps as Record<string, unknown>)
      : {};
  const automation =
    ops.automation && typeof ops.automation === "object"
      ? (ops.automation as Record<string, unknown>)
      : {};
  const legacyEffects = automation.enabled === true && automation.markWonFromJobs !== false;
  return {
    available: !legacyEffects,
    reason: legacyEffects ? "integration_legacy_effects_required" : null,
  };
}
