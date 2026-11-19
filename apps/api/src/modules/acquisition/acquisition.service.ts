import { acquisitionLeads, contacts, contactEmails, contactPhones, leadContactLinks, leads, type db } from "@scalyns/db";
import { and, desc, eq, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { loadAcquisitionModel } from "./acquisition-cycle.service.js";

export type AcquisitionSource = "google_ads" | "google_local_services" | "quo" | "jobber";

export interface AcquisitionLeadInput {
  source: AcquisitionSource;
  sourceEntity?: string;
  sourceId: string;
  arrivedAt?: Date | null;
  status?: "arrived" | "qualified" | "won" | "lost";
  wonAt?: Date | null;
  contactName?: string | null;
  contactPhone?: string | null;
  contactEmail?: string | null;
  valueAmount?: string | null;
  valueCurrency?: string | null;
  rawPayload?: Record<string, unknown>;
}

export async function upsertAcquisitionLead(database: typeof db, workspaceId: string, connectorConfigId: string | undefined, input: AcquisitionLeadInput) {
  const values = {
    workspaceId,
    connectorConfigId,
    source: input.source,
    sourceEntity: input.sourceEntity,
    sourceId: input.sourceId,
    arrivedAt: input.arrivedAt ?? undefined,
    status: input.status ?? "arrived",
    wonAt: input.wonAt ?? undefined,
    contactName: input.contactName ?? undefined,
    contactPhone: normalizePhone(input.contactPhone),
    contactEmail: normalizeEmail(input.contactEmail),
    valueAmount: input.valueAmount ?? undefined,
    valueCurrency: input.valueCurrency ?? undefined,
    rawPayload: input.rawPayload ?? {},
    updatedAt: new Date(),
  };
  return database.transaction(async (tx) => {
    // PostgreSQL's older unique index treats NULL connector IDs as distinct. Serialize the source identity too.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`${workspaceId}:${connectorConfigId ?? "local"}:${input.source}:${input.sourceId}`},0))`);
    const [existing] = await tx.select().from(acquisitionLeads).where(and(eq(acquisitionLeads.workspaceId, workspaceId), connectorConfigId ? eq(acquisitionLeads.connectorConfigId, connectorConfigId) : isNull(acquisitionLeads.connectorConfigId), eq(acquisitionLeads.source, input.source), eq(acquisitionLeads.sourceId, input.sourceId))).orderBy(acquisitionLeads.createdAt).limit(1).for("update");
    const [updated] = existing
      ? await tx.update(acquisitionLeads).set({ ...values, status: existing.crmContactId || existing.crmLeadId ? existing.status : values.status }).where(eq(acquisitionLeads.id, existing.id)).returning()
      : await tx.insert(acquisitionLeads).values(values).returning();
    return updated ?? null;
  });
}

/** Reconcile source records with a service-confirmed acquisition cycle, including corrected historical dates. */
export async function reconcileAcquisitionLeads(database: typeof db, workspaceId: string, connectorConfigId?: string, limit = 500) {
  const conditions = [eq(acquisitionLeads.workspaceId, workspaceId)];
  if (connectorConfigId) conditions.push(eq(acquisitionLeads.connectorConfigId, connectorConfigId));
  const rows = await database.select().from(acquisitionLeads).where(and(...conditions)).orderBy(acquisitionLeads.updatedAt, acquisitionLeads.id).limit(limit);
  const model = await loadAcquisitionModel(database, workspaceId, sql`true`, { includeUnmatched: true });
  let matched = 0;
  let won = 0;
  for (const row of rows) {
    const contactMatch = await matchCrmContact(database, workspaceId, row);
    if (!contactMatch) {
      // Rotate unresolved rows as well, so a page of unmatched arrivals cannot starve later records.
      await database.update(acquisitionLeads).set({ updatedAt: new Date() }).where(eq(acquisitionLeads.id, row.id));
      continue;
    }
    const leadMatch = await matchCrmLead(database, workspaceId, contactMatch.contactId, row.arrivedAt);
    const decision = model.decisions.find((entry) => entry.demand.id === `arrival:${row.id}`);
    const cycle = model.cycles.find((entry) => entry.id === decision?.cycleId);
    const wonAt = cycle?.firstServiceAt && (!row.arrivedAt || cycle.firstServiceAt >= row.arrivedAt) ? cycle.firstServiceAt : null;
    const status: typeof row.status = wonAt ? "won" : row.status === "lost" ? "lost" : "qualified";
    const crmLeadId = leadMatch?.id ?? cycle?.leadIds[0] ?? row.crmLeadId;
    if (row.crmContactId === contactMatch.contactId && row.crmLeadId === crmLeadId && row.status === status && row.wonAt?.getTime() === wonAt?.getTime()) {
      await database.update(acquisitionLeads).set({ updatedAt: new Date() }).where(eq(acquisitionLeads.id, row.id));
      continue;
    }
    await database.update(acquisitionLeads).set({
      crmContactId: contactMatch.contactId,
      crmLeadId,
      matchedStrategy: contactMatch.strategy,
      status,
      wonAt,
      valueAmount: status === "won" ? cycle?.valueAmount ?? null : row.valueAmount,
      valueCurrency: status === "won" ? cycle?.valueCurrency ?? null : row.valueCurrency,
      updatedAt: new Date(),
    }).where(eq(acquisitionLeads.id, row.id));
    matched += 1;
    if (status === "won") won += 1;
  }
  return { matched, won };
}

export async function acquisitionSummary(database: typeof db, workspaceId: string) {
  const rows = await database.select().from(acquisitionLeads).where(eq(acquisitionLeads.workspaceId, workspaceId));
  const sources = new Map<string, { arrived: number; matched: number; won: number; lost: number; open: number; value: number }>();
  for (const row of rows) {
    const entry = sources.get(row.source) ?? { arrived: 0, matched: 0, won: 0, lost: 0, open: 0, value: 0 };
    entry.arrived += 1;
    if (row.crmContactId || row.crmLeadId) entry.matched += 1;
    if (row.status === "won") { entry.won += 1; entry.value += Number(row.valueAmount ?? 0) || 0; }
    if (row.status === "lost") entry.lost += 1;
    if (row.status === "arrived" || row.status === "qualified") entry.open += 1;
    sources.set(row.source, entry);
  }
  return [...sources.entries()].map(([source, entry]) => ({
    source,
    arrived: entry.arrived,
    matched: entry.matched,
    won: entry.won,
    lost: entry.lost,
    open: entry.open,
    unmatched: entry.arrived - entry.matched,
    value: entry.value,
    matchRate: entry.arrived ? entry.matched / entry.arrived : 0,
    closedRate: entry.arrived ? entry.won / entry.arrived : 0,
  }));
}

type Lead = typeof acquisitionLeads.$inferSelect;

export async function listAcquisitionLeadRows(database: typeof db, workspaceId: string, input: { status?: "all" | "unmatched" | "won" | "open"; source?: string; limit: number }) {
  const conditions: SQL[] = [eq(acquisitionLeads.workspaceId, workspaceId)];
  if (input.source) conditions.push(eq(acquisitionLeads.source, input.source));
  if (input.status === "unmatched") conditions.push(sql`${acquisitionLeads.crmContactId} is null and ${acquisitionLeads.crmLeadId} is null`);
  else if (input.status === "won") conditions.push(eq(acquisitionLeads.status, "won"));
  else if (input.status === "open") conditions.push(inArray(acquisitionLeads.status, ["arrived", "qualified"]));
  const rows = await database.select().from(acquisitionLeads).where(and(...conditions)).orderBy(desc(acquisitionLeads.arrivedAt), desc(acquisitionLeads.createdAt)).limit(input.limit);
  return rows.map((row) => ({
    id: row.id,
    source: row.source,
    arrivedAt: row.arrivedAt?.toISOString() ?? null,
    status: row.status,
    wonAt: row.wonAt?.toISOString() ?? null,
    contactName: row.contactName,
    contactPhone: row.contactPhone,
    contactEmail: row.contactEmail,
    crmLeadId: row.crmLeadId,
    crmContactId: row.crmContactId,
    matchedStrategy: row.matchedStrategy,
    valueAmount: row.valueAmount,
    valueCurrency: row.valueCurrency,
  }));
}

async function matchCrmContact(database: typeof db, workspaceId: string, lead: Lead): Promise<{ contactId: string; strategy: string } | undefined> {
  const phone = normalizePhone(lead.contactPhone);
  const email = normalizeEmail(lead.contactEmail);
  if (!phone && !email) return undefined;

  const phoneContacts = phone
    ? await database.select({ id: contacts.id }).from(contactPhones).innerJoin(contacts, eq(contacts.id, contactPhones.contactId)).where(and(eq(contacts.workspaceId, workspaceId), isNull(contacts.archivedAt), sql`regexp_replace(${contactPhones.phone}, '[^0-9]+', '', 'g') = ${digits(phone)}`)).limit(2)
    : [];
  const emailContacts = email
    ? await database.select({ id: contacts.id }).from(contactEmails).innerJoin(contacts, eq(contacts.id, contactEmails.contactId)).where(and(eq(contacts.workspaceId, workspaceId), isNull(contacts.archivedAt), sql`lower(${contactEmails.email}) = ${email}`)).limit(2)
    : [];

  const byPhone = new Set(phoneContacts.map((row) => row.id));
  const byEmail = new Set(emailContacts.map((row) => row.id));
  const union = [...new Set([...byPhone, ...byEmail])];
  if (union.length === 1) return { contactId: union[0]!, strategy: byPhone.size === 1 ? "phone" : "email" };

  const primaryConditions = [eq(contacts.workspaceId, workspaceId), isNull(contacts.archivedAt)];
  const identityConditions = [
    phone ? sql`regexp_replace(${contacts.primaryPhone}, '[^0-9]+', '', 'g') = ${digits(phone)}` : undefined,
    email ? sql`lower(${contacts.primaryEmail}) = ${email}` : undefined,
  ].filter((value): value is SQL => Boolean(value));
  if (identityConditions.length) {
    const primary = await database.select({ id: contacts.id }).from(contacts).where(and(...primaryConditions, ...identityConditions)).limit(2);
    if (primary.length === 1) return { contactId: primary[0]!.id, strategy: "identifier" };
  }
  return undefined;
}

async function matchCrmLead(database: typeof db, workspaceId: string, contactId: string, arrivedAt: Date | null) {
  const linked = await database.select().from(leadContactLinks).where(eq(leadContactLinks.contactId, contactId));
  const linkedIds = linked.map((link) => link.leadId);
  const conditions = [eq(leads.workspaceId, workspaceId), sql`(${leads.recordKind} = 'opportunity' or (${leads.recordKind} = 'customer' and ${leads.commercialStatus} is not null))`, isNull(leads.archivedAt)];
  const idCondition = linkedIds.length ? or(eq(leads.primaryContactId, contactId), or(...linkedIds.map((id) => eq(leads.id, id)))) : eq(leads.primaryContactId, contactId);
  const records = await database.select().from(leads).where(and(...conditions, idCondition));
  const rows = records.map((lead) => ({ ...lead, status: lead.commercialStatus ?? lead.status, closedAt: lead.commercialStatus ? lead.commercialClosedAt : lead.closedAt, valueAmount: lead.commercialStatus ? lead.commercialValueAmount : lead.valueAmount, valueCurrency: lead.commercialValueCurrency ?? lead.valueCurrency }));
  return rows.filter((lead) => lead.status === "won" && (!arrivedAt || lead.closedAt && lead.closedAt >= arrivedAt)).sort((a, b) => (a.closedAt?.getTime() ?? 0) - (b.closedAt?.getTime() ?? 0))[0] ?? rows.find((lead) => lead.status === "open");
}

function normalizePhone(value?: string | null) {
  const digits = (value ?? "").replace(/\D/g, "");
  return digits.length >= 7 ? digits : undefined;
}
function digits(value: string) { return value.replace(/[^0-9]/g, ""); }
function normalizeEmail(value?: string | null) { return (value ?? "").trim().toLowerCase() || undefined; }
