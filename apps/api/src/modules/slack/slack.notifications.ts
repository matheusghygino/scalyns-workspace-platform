import type { db } from "@scalyns/db";

import { getSlackBotToken, listConnectedSlackInstalls, postSlackMessage } from "./slack.service.js";

export async function notifySlackLeadWon(
  database: typeof db,
  input: { leadId: string; title: string; valueAmount?: string | null; valueCurrency?: string | null; workspaceId: string },
  env: { secretsEncryptionKey?: string } = {},
) {
  const installs = await listConnectedSlackInstalls(database, input.workspaceId);
  const install = installs.find((item) => item.settings.crm.leadWonNotification.enabled && item.settings.crm.leadWonNotification.channelId);
  const channelId = install?.settings.crm.leadWonNotification.channelId;
  if (!install || !channelId) return;

  const token = await getSlackBotToken(database, install.config.id, env.secretsEncryptionKey);
  const value = input.valueAmount ? ` Valor: ${input.valueCurrency ?? ""} ${input.valueAmount}.` : "";
  const template = install.settings.crm.leadWonNotification.messageTemplate;
  await postSlackMessage({
    channelId,
    token,
    text: template ? renderLeadWonTemplate(template, input) : `Lead ganho: ${input.title}.${value}`,
  });
}

function renderLeadWonTemplate(template: string, lead: { leadId: string; title: string; valueAmount?: string | null; valueCurrency?: string | null; workspaceId: string }) {
  return template
    .replaceAll("{{lead.id}}", lead.leadId)
    .replaceAll("{{lead.title}}", lead.title)
    .replaceAll("{{lead.value}}", lead.valueAmount ? `${lead.valueCurrency ?? ""} ${lead.valueAmount}`.trim() : "");
}
