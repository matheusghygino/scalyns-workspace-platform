import { activities, dashboardWidgets, dashboards, leadNotes, leadSources, leadTags, leads, organizations, pipelineStages, pipelines, workRequestBoards, workRequestCategories, workRequestChecklistItems, workRequestComments, workRequests, type db } from "@scalyns/db";

import { createContact } from "../contacts/contacts.service.js";
import { defaultDashboardWidgets } from "../dashboard/dashboard.defaults.js";

interface SeedContext {
  membershipId: string;
  userId: string;
  workspaceId: string;
}

/** Deterministic RNG so every demo workspace looks the same. */
function mulberry32(seed: number) {
  let state = seed;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

const tagPalette = [
  { name: "Hot", color: "#ef4444" },
  { name: "Warm", color: "#f59e0b" },
  { name: "Cold", color: "#3b82f6" },
  { name: "Follow-up", color: "#8b5cf6" },
  { name: "Priority", color: "#f97316" },
  { name: "Referral", color: "#10b981" },
];

const salesSources = ["Website", "Google Ads", "Meta Ads", "Google Local Services", "Orgânico", "Referral"];
const serviceSources = ["Website", "Google Ads", "Phone call", "Referral"];

const salesTitles = [
  "Kitchen remodel — Miller residence",
  "Bathroom renovation — Thompson",
  "Roof inspection — Northgate Plaza",
  "Deck build — Lakeview backyard",
  "Window replacement — 12 units",
  "Basement finishing — Harbor Ave",
  "Driveway sealing — Summit Realty",
  "Garage door repair — Oak Apartments",
  "Fence installation — Evergreen lot",
  "Interior painting — Brightline offices",
  "Floor refinishing — Coastal Cafe",
  "HVAC maintenance contract",
  "Water heater replacement — Unit 4B",
  "Insulation upgrade — attic",
  "Pressure washing — storefront",
  "Gutter cleaning — spring",
  "Siding repair — north wing",
  "Tile backsplash — suite 210",
  "Patio pavers — backyard",
  "Shed assembly — Hillside lot",
  "Drywall repair — rental unit",
  "Countertop replacement — duplex",
  "Lighting retrofit — lobby",
  "Handrail installation — stairs",
];

const serviceTitles = [
  "Recurring janitorial — weekly",
  "Deep clean — 3BR move-out",
  "Carpet steam — office floor 2",
  "Post-construction cleanup",
  "Emergency leak repair",
  "Window cleaning — storefront",
  "Quarterly HVAC filter swap",
  "Floor polish — lobby and halls",
  "Restroom sanitation — weekly",
  "Event cleanup — conference",
];

const companies = [
  { domain: "northgatepg.com", name: "Northgate Property Group", person: "Sarah Coleman" },
  { domain: "brightlineoffices.com", name: "Brightline Offices", person: "Daniel Reyes" },
  { domain: "summitrealty.com", name: "Summit Realty", person: "Megan Foster" },
  { domain: "harbordental.com", name: "Harbor Dental", person: "Dr. Alan Pierce" },
  { domain: "coastalcafe.com", name: "Coastal Cafe", person: "Nina Alvarez" },
  { domain: "evergreenchurch.org", name: "Evergreen Church", person: "Pastor John Miles" },
  { domain: "fitnessonegym.com", name: "Fitness One Gym", person: "Carla Mendes" },
  { domain: "lakeviewhotel.com", name: "Lakeview Hotel", person: "Tom Becker" },
];

const people = [
  "James Miller", "Ashley Thompson", "Robert Chen", "Emily Carter", "Michael Brooks", "Laura Simmons",
  "David Walker", "Jessica Reed", "Brian Hayes", "Olivia Grant", "Kevin Doyle", "Rachel Stone",
  "Paul Newman", "Grace Bennett", "Mark Foster", "Hannah Price", "Chris Dalton", "Amber Woods",
];

export async function seedDemoWorkspace(database: typeof db, context: SeedContext): Promise<void> {
  const { membershipId, userId, workspaceId } = context;
  const random = mulberry32(20251016);
  const pick = <T>(items: T[]): T => items[Math.floor(random() * items.length)]!;
  const between = (min: number, max: number) => Math.round(min + random() * (max - min));
  const daysAgo = (days: number) => {
    const date = new Date();
    date.setDate(date.getDate() - days);
    date.setHours(between(8, 18), between(0, 59), 0, 0);
    return date;
  };
  const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000);
  const afterDays = (date: Date, days: number) => {
    const next = new Date(date);
    next.setDate(next.getDate() + days);
    return next > new Date() ? new Date() : next;
  };

  // Pipelines: Sales (6 stages) + Service (5 stages)
  const [salesPipeline] = await database.insert(pipelines).values({
    color: "#3478f6", createdByMembershipId: membershipId, description: "Primary sales pipeline", isDefault: true, key: "sales",
    name: "Sales", ownerMembershipId: membershipId, visibility: "workspace", workspaceId,
  }).returning();
  const sales = await database.insert(pipelineStages).values([
    { color: "#64748b", key: "new", name: "New", order: 10, pipelineId: salesPipeline!.id, probability: 10, type: "open", workspaceId },
    { color: "#2563eb", key: "contacted", name: "Contacted", order: 20, pipelineId: salesPipeline!.id, probability: 30, type: "open", workspaceId },
    { color: "#8b5cf6", key: "proposal", name: "Proposal", order: 30, pipelineId: salesPipeline!.id, probability: 50, type: "open", workspaceId },
    { color: "#f59e0b", key: "negotiation", name: "Negotiation", order: 40, pipelineId: salesPipeline!.id, probability: 70, type: "open", workspaceId },
    { color: "#16a34a", isProtected: true, key: "won", name: "Won", order: 50, pipelineId: salesPipeline!.id, probability: 100, type: "won", workspaceId },
    { color: "#dc2626", isProtected: true, key: "lost", name: "Lost", order: 60, pipelineId: salesPipeline!.id, probability: 0, type: "lost", workspaceId },
  ]).returning();
  const salesStageByKey = Object.fromEntries(sales.map((stage) => [stage.key, stage]));

  const [servicePipeline] = await database.insert(pipelines).values({
    color: "#8062e8", createdByMembershipId: membershipId, description: "Recurring and service work", isDefault: false, key: "service",
    name: "Service", ownerMembershipId: membershipId, visibility: "workspace", workspaceId,
  }).returning();
  const service = await database.insert(pipelineStages).values([
    { color: "#64748b", key: "request", name: "New Request", order: 10, pipelineId: servicePipeline!.id, probability: 10, type: "open", workspaceId },
    { color: "#3b82f6", key: "scheduled", name: "Scheduled", order: 20, pipelineId: servicePipeline!.id, probability: 40, type: "open", workspaceId },
    { color: "#f59e0b", key: "in_progress", name: "In Progress", order: 30, pipelineId: servicePipeline!.id, probability: 60, type: "open", workspaceId },
    { color: "#00b989", isProtected: true, key: "completed", name: "Completed", order: 40, pipelineId: servicePipeline!.id, probability: 100, type: "won", workspaceId },
    { color: "#dc2626", isProtected: true, key: "canceled", name: "Canceled", order: 50, pipelineId: servicePipeline!.id, probability: 0, type: "lost", workspaceId },
  ]).returning();
  const serviceStageByKey = Object.fromEntries(service.map((stage) => [stage.key, stage]));

  // Organizations + contacts
  const organizationRows = await database.insert(organizations).values(companies.map((company) => ({
    createdByMembershipId: membershipId, domain: company.domain, name: company.name,
    primaryEmail: `info@${company.domain}`, workspaceId,
  }))).returning();

  const contactIds: string[] = [];
  for (const [index, person] of people.entries()) {
    const company = companies[index % companies.length]!;
    const [firstName, ...rest] = person.split(" ");
    const lastName = rest.join(" ");
    const email = `${firstName!.toLowerCase()}.${lastName.toLowerCase().replace(/[^a-z]/g, "")}@${company.domain}`;
    const result = await createContact(database, {
      addresses: [], customFields: {},
      emails: [{ email, isPrimary: true, label: "work" }],
      firstName, forced: true, fullName: person, lastName,
      phones: [{ isPrimary: true, label: "mobile", phone: `+1 (617) ${between(200, 989)}-${between(1000, 9999)}` }],
      primaryEmail: email, primaryPhone: undefined, tags: [], type: "person",
    }, { membershipId, userId, workspaceId });
    if (result.contact?.id) contactIds.push(result.contact.id);
  }

  // Leads — sales pipeline
  const salesPlan: Array<{ key: keyof typeof salesStageByKey & string; count: number; min: number; max: number }> = [
    { count: 14, key: "new", max: 6500, min: 900 },
    { count: 12, key: "contacted", max: 12000, min: 2500 },
    { count: 10, key: "proposal", max: 22000, min: 6000 },
    { count: 8, key: "negotiation", max: 42000, min: 12000 },
    { count: 8, key: "won", max: 38000, min: 8000 },
    { count: 7, key: "lost", max: 18000, min: 3000 },
  ];
  const usedSources = new Set<string>(salesSources);
  let salesIndex = 0;
  let todayLeads = 0;
  const todayTarget = 4;
  const leadRows: Array<typeof leads.$inferInsert> = [];
  for (const plan of salesPlan) {
    for (let index = 0; index < plan.count; index += 1) {
      const baseTitle = salesTitles[salesIndex % salesTitles.length]!;
      const cycle = Math.floor(salesIndex / salesTitles.length);
      const title = cycle > 0 ? `${baseTitle} (${cycle + 1})` : baseTitle;
      const createdAt = todayLeads < todayTarget && index % 5 === 0 ? minutesAgo(between(45, 600)) : daysAgo(between(1, 58));
      if (todayLeads < todayTarget && createdAt.getTime() > Date.now() - 24 * 60 * 60 * 1000) todayLeads += 1;
      const status = plan.key === "won" ? "won" : plan.key === "lost" ? "lost" : "open";
      leadRows.push({
        createdAt, createdByMembershipId: membershipId, organizationId: organizationRows[salesIndex % organizationRows.length]?.id,
        ownerMembershipId: membershipId, pipelineId: salesPipeline!.id, primaryContactId: contactIds[salesIndex % contactIds.length],
        source: pick(salesSources), stageId: salesStageByKey[plan.key]!.id, status,
        title, updatedAt: createdAt, valueAmount: String(between(plan.min, plan.max)) + ".00", valueCurrency: "USD", workspaceId,
        closedAt: status === "open" ? null : afterDays(createdAt, between(1, 8)),
      });
      salesIndex += 1;
    }
  }
  const servicePlan: Array<{ key: string; count: number }> = [
    { count: 4, key: "request" }, { count: 3, key: "scheduled" }, { count: 3, key: "in_progress" }, { count: 3, key: "completed" }, { count: 1, key: "canceled" },
  ];
  let serviceIndex = 0;
  for (const plan of servicePlan) {
    for (let index = 0; index < plan.count; index += 1) {
      const createdAt = daysAgo(between(1, 45));
      const status = plan.key === "completed" ? "won" : plan.key === "canceled" ? "lost" : "open";
      leadRows.push({
        createdAt, createdByMembershipId: membershipId, organizationId: organizationRows[serviceIndex % organizationRows.length]?.id,
        ownerMembershipId: membershipId, pipelineId: servicePipeline!.id, primaryContactId: contactIds[serviceIndex % contactIds.length],
        source: pick(serviceSources), stageId: serviceStageByKey[plan.key]!.id, status,
        title: serviceTitles[serviceIndex % serviceTitles.length]!, updatedAt: createdAt,
        valueAmount: String(between(280, 4800)) + ".00", valueCurrency: "USD", workspaceId,
        closedAt: status === "open" ? null : afterDays(createdAt, between(1, 5)),
      });
      serviceIndex += 1;
    }
  }
  const insertedLeads = await database.insert(leads).values(leadRows).returning({ id: leads.id, status: leads.status, stageId: leads.stageId, title: leads.title });

  const tagRows: Array<typeof leadTags.$inferInsert> = [];
  for (const lead of insertedLeads) {
    const tagCount = between(0, 2);
    const shuffled = [...tagPalette].sort(() => random() - 0.5).slice(0, tagCount);
    for (const tag of shuffled) tagRows.push({ leadId: lead.id, tag: `${tag.name}::${tag.color}`, workspaceId });
  }
  if (tagRows.length) await database.insert(leadTags).values(tagRows);

  await database.insert(leadSources).values([...usedSources].map((name) => ({ name, workspaceId }))).onConflictDoNothing();

  // Lead notes
  await database.insert(leadNotes).values([
    { body: "Initial call went well — budget approved for Q3.", createdByMembershipId: membershipId, leadId: insertedLeads[0]!.id, workspaceId },
    { body: "Client requested a revised estimate with two paint options.", createdByMembershipId: membershipId, leadId: insertedLeads[3]!.id, workspaceId },
    { body: "Decision maker will confirm by Friday afternoon.", createdByMembershipId: membershipId, leadId: insertedLeads[7]!.id, workspaceId },
    { body: "Site access: gate code 4231, ask for Sarah at the front desk.", createdByMembershipId: membershipId, leadId: insertedLeads[12]!.id, workspaceId },
    { body: "Competitor quote came in slightly lower; highlighted timeline advantage.", createdByMembershipId: membershipId, leadId: insertedLeads[18]!.id, workspaceId },
    { body: "Contract emailed. Waiting for signature.", createdByMembershipId: membershipId, leadId: insertedLeads[25]!.id, workspaceId },
  ]);

  // Activities — pending (today/future/overdue) and completed
  const activityTypes = ["call", "meeting", "task", "email_followup"];
  const activityRows: Array<typeof activities.$inferInsert> = [];
  const activityTitles = [
    "Follow-up call — estimate approval",
    "Site walkthrough with client",
    "Send updated proposal",
    "Confirm crew schedule",
    "Email follow-up — documents",
    "Call — schedule inspection",
    "Meeting — contract review",
    "Request deposit payment",
    "Order materials checklist",
    "Check permit status",
  ];
  for (let index = 0; index < 26; index += 1) {
    const completed = index % 4 === 0;
    const overdue = !completed && index % 5 === 1;
    const dueAt = completed ? daysAgo(between(2, 20)) : overdue ? daysAgo(between(1, 6)) : index % 3 === 0 ? new Date(Date.now() + between(2, 6) * 60 * 60_000) : daysAgo(-between(1, 12));
    activityRows.push({
      createdByMembershipId: membershipId, dueAt, leadId: insertedLeads[index % insertedLeads.length]!.id, ownerMembershipId: membershipId,
      priority: pick(["low", "medium", "high"]), status: completed ? "completed" : "pending", title: pick(activityTitles),
      type: pick(activityTypes), visibility: "workspace", workspaceId,
      completedAt: completed ? dueAt : null, completedByMembershipId: completed ? membershipId : null,
    });
  }
  await database.insert(activities).values(activityRows);

  // Work requests board
  const [board] = await database.insert(workRequestBoards).values({
    color: "#3478f6", createdByMembershipId: membershipId, description: "Operational requests for the demo",
    isDefault: true, name: "Operations", ownerMembershipId: membershipId, visibility: "workspace", workspaceId,
  }).returning();
  const categories = await database.insert(workRequestCategories).values([
    { color: "#2563eb", name: "Client Request", order: 10, workspaceId },
    { color: "#64748b", name: "Material", order: 20, workspaceId },
    { color: "#16a34a", name: "Scheduling", order: 30, workspaceId },
    { color: "#ca8a04", name: "Inspection", order: 40, workspaceId },
    { color: "#dc2626", name: "Repair", order: 50, workspaceId },
    { color: "#7c3aed", name: "Subcontractor", order: 60, workspaceId },
  ]).returning();
  const requestPlan: Array<{ status: string; title: string; dueInDays: number; priority: string }> = [
    { dueInDays: 2, priority: "high", status: "new", title: "Order tile for Miller kitchen" },
    { dueInDays: 5, priority: "normal", status: "new", title: "Send revised estimate — Thompson bath" },
    { dueInDays: 1, priority: "urgent", status: "in_progress", title: "Fix water leak at Lakeview suite 12" },
    { dueInDays: 3, priority: "normal", status: "in_progress", title: "Schedule dumpster delivery" },
    { dueInDays: -2, priority: "high", status: "waiting", title: "Waiting on permit approval — deck" },
    { dueInDays: 7, priority: "low", status: "todo", title: "Reorder safety equipment" },
    { dueInDays: -1, priority: "urgent", status: "waiting", title: "Subcontractor quote — electric panel" },
    { dueInDays: 10, priority: "normal", status: "todo", title: "Quarterly HVAC filter swap — Brightline" },
    { dueInDays: 0, priority: "high", status: "done", title: "Punch list — Coastal Cafe" },
    { dueInDays: -5, priority: "normal", status: "done", title: "Deposit received — Evergreen fence" },
  ];
  const insertedRequests = await database.insert(workRequests).values(requestPlan.map((plan, index) => ({
    boardId: board!.id, categoryId: categories[index % categories.length]!.id, contactId: contactIds[index % contactIds.length],
    createdByMembershipId: membershipId, description: `Demo operational request #${index + 1}.`, dueDate: daysAgo(-plan.dueInDays),
    organizationId: organizationRows[index % organizationRows.length]?.id, ownerMembershipId: membershipId, priority: plan.priority,
    relatedProjectRef: `PRJ-${1000 + index}`, status: plan.status, title: plan.title, workspaceId,
    completedAt: plan.status === "done" ? daysAgo(between(0, 2)) : null,
  }))).returning({ id: workRequests.id, title: workRequests.title, status: workRequests.status });

  const checklistRows: Array<typeof workRequestChecklistItems.$inferInsert> = [];
  for (const request of insertedRequests.slice(0, 4)) {
    const items = ["Confirm measurements", "Check stock availability", "Schedule with client", "File receipt"];
    for (const [index, title] of items.entries()) {
      const isCompleted = index < 2;
      checklistRows.push({ completedAt: isCompleted ? daysAgo(1) : null, completedByMembershipId: isCompleted ? membershipId : null, isCompleted, order: index * 10, title, workRequestId: request.id, workspaceId });
    }
  }
  await database.insert(workRequestChecklistItems).values(checklistRows);

  await database.insert(workRequestComments).values(insertedRequests.slice(0, 3).flatMap((request) => [
    { body: `Updated the client about "${request.title}" — awaiting confirmation.`, createdByMembershipId: membershipId, workRequestId: request.id, workspaceId },
    { body: "Materials list checked with the supplier.", createdByMembershipId: membershipId, workRequestId: request.id, workspaceId },
  ]));

  // Dashboard with the standard widgets (Jobber widgets are skipped in the demo)
  const [dashboard] = await database.insert(dashboards).values({
    createdByMembershipId: membershipId, isDefault: true, name: "Scalyns BI Hub", slug: "default", updatedByMembershipId: membershipId, workspaceId,
  }).returning();
  const widgets = defaultDashboardWidgets.filter((widget) => !widget.datasetKey.startsWith("jobber"));
  await database.insert(dashboardWidgets).values(widgets.map((widget, index) => ({
    config: widget.config as Record<string, unknown>, createdByMembershipId: membershipId, dashboardId: dashboard!.id,
    datasetKey: widget.datasetKey, metricKey: widget.metricKey, position: { order: index }, size: widget.size,
    title: widget.title, type: widget.type, updatedByMembershipId: membershipId, workspaceId,
  })));
}
