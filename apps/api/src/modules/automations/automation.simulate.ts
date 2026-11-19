import { and, eq, isNull } from "drizzle-orm";
import { automationFlows, contacts, organizations, type db } from "@scalyns/db";

import { badRequest, notFound } from "../../shared/http/errors.js";
import { getLead } from "../pipelines/pipeline.service.js";
import { automationDefinitionSchema, evaluateConditions, renderWorkflowText, type AutomationActionStep, type AutomationStep } from "./automation.definition.js";
import { automationDefinitionForFlow } from "./automation.events.js";

export async function simulateAutomation(database: typeof db, input: { flowId: string; leadId: string; membershipId: string; workspaceId: string }) {
  const [flow] = await database.select().from(automationFlows).where(and(eq(automationFlows.id, input.flowId), eq(automationFlows.workspaceId, input.workspaceId), isNull(automationFlows.archivedAt))).limit(1);
  if (!flow) throw notFound("automation_not_found");
  const definition = automationDefinitionForFlow(flow);
  const parsed = automationDefinitionSchema.safeParse(definition);
  if (!parsed.success) throw badRequest("automation_definition_invalid");
  const lead = await getLead(database, { leadId: input.leadId, membershipId: input.membershipId, scope: "workspace", workspaceId: input.workspaceId });
  if (!lead || lead.archivedAt) throw notFound("lead_not_found");
  const [contact] = lead.primaryContactId ? await database.select().from(contacts).where(and(eq(contacts.id, lead.primaryContactId), eq(contacts.workspaceId, input.workspaceId), isNull(contacts.archivedAt))).limit(1) : [];
  const [organization] = lead.organizationId ? await database.select().from(organizations).where(and(eq(organizations.id, lead.organizationId), eq(organizations.workspaceId, input.workspaceId), isNull(organizations.archivedAt))).limit(1) : [];
  const context = { lead: { ...lead, custom: lead.customFields }, contact: contact ?? null, organization: organization ?? null, activity: null, event: {} };
  const conditionsMatched = evaluateConditions(parsed.data.conditions, context);
  const planned: Array<Record<string, unknown>> = [];
  const text = (value: string) => renderWorkflowText(value, context);
  const describe = (step: AutomationActionStep) => {
    switch (step.type) {
      case "update_lead": return { fields: Object.keys(step.config.customFields), tags: step.config.addTags, ownerMembershipId: step.config.ownerMembershipId ?? null, description: step.config.description ? text(step.config.description) : null };
      case "move_stage": return { stageId: step.config.stageId };
      case "create_activity": return { title: text(step.config.title), type: step.config.activityType, dueInMinutes: step.config.dueInMinutes };
      case "create_note": return { body: text(step.config.body) };
      case "send_email": return { accountId: step.config.accountId, recipient: contact?.primaryEmail ?? null, subject: step.config.subject ? text(step.config.subject) : null, templateId: step.config.templateId ?? null };
      case "send_sms": return { channelId: step.config.channelId, recipient: contact?.primaryPhone ?? null, content: text(step.config.content) };
      case "notify_slack": return { channelId: step.config.channelId, text: text(step.config.text) };
      case "http_request": return { url: text(step.config.url), method: step.config.method };
      case "run_ai_analysis": return { ruleId: step.config.ruleId };
      case "stop": return { stopped: true };
      default: return {};
    }
  };
  const visit = (steps: AutomationStep[], depth = 0) => {
    for (const step of steps) {
      if (step.type === "wait") { planned.push({ id: step.id, type: "wait", willRun: true, minutes: step.config.minutes }); continue; }
      if (step.type === "branch") {
        const matched = evaluateConditions(step.config.conditions, context);
        planned.push({ id: step.id, type: "branch", willRun: true, matched });
        if (depth < 2) visit(matched ? step.config.then : step.config.else, depth + 1);
        continue;
      }
      planned.push({ id: step.id, type: step.type, willRun: conditionsMatched, ...describe(step) });
      if (step.type === "stop") break;
    }
  };
  visit(parsed.data.steps);
  return { conditionsMatched, steps: planned, leadId: lead.id, flowVersion: flow.version };
}

