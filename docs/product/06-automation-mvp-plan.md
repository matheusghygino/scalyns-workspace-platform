# Automation MVP Plan

> Created: 2026-06-24
> Status: MVP planning override for `docs/specs/06-automation.spec.md`

## Context

The original automation spec marks automations as post-MVP. The CRM MVP now needs a small but functional automation layer focused on pipeline events and external API/webhook integrations.

## MVP Goal

Allow workspace users to create simple automations such as:

- when a lead/card reaches a specific pipeline stage, move it to another stage or pipeline
- when a lead/card is created, updated, moved, won or lost, emit an event that external systems can consume
- call an external webhook when a relevant pipeline event happens
- expose API endpoints so external systems can create/move/update leads and trigger automations safely

## Automation Page

Initial page: `Automations` inside the CRM app navigation.

Recommended layout:

- Header with status summary: active automations, paused automations, failed runs
- List of automation cards with name, trigger, main action, status and last run
- Primary action: `Create automation`
- Filters: status, trigger type, pipeline
- Empty state explaining common examples

Create/edit flow for MVP:

- Step 1: Basic info
- Step 2: Trigger
- Step 3: Conditions
- Step 4: Actions
- Step 5: Review and activate

No visual canvas in the MVP. Use form-based rules first.

## MVP Triggers

Initial triggers:

- `lead.created`
- `lead.updated`
- `lead.moved`
- `lead.won`
- `lead.lost`

Trigger fields:

- pipeline
- from stage
- to stage
- lead owner
- lead source
- lead tag
- custom field value

Most urgent trigger:

- `lead.moved` with `toStageId`

## MVP Actions

Initial actions:

- move lead to stage
- move lead to pipeline and stage
- update lead field
- add lead tag
- create activity
- call webhook

Most urgent actions:

- `move_lead`
- `call_webhook`

## MVP Conditions

Initial condition model:

- field
- operator
- value

Operators:

- equals
- not equals
- contains
- exists
- greater than
- less than

Conditions should be optional in v1.

## API Surface

Automation management:

- `GET /automations`
- `POST /automations`
- `GET /automations/:id`
- `PATCH /automations/:id`
- `DELETE /automations/:id`
- `POST /automations/:id/activate`
- `POST /automations/:id/pause`
- `GET /automations/:id/runs`

Event/webhook/API integration:

- `GET /automation-events`
- `POST /automation-events/test`
- `GET /webhooks`
- `POST /webhooks`
- `PATCH /webhooks/:id`
- `DELETE /webhooks/:id`
- `POST /webhooks/:id/test`

The existing pipeline API remains the canonical API for external systems to move cards:

- `POST /leads/:id/move`

## Event Emission Points

Initial event emission should happen inside pipeline service methods:

- after lead create
- after lead update
- after lead move
- after lead won/lost

The current code already writes audit logs for these actions. MVP automation can consume from the same service-level events first, then evolve to a dedicated async event table/worker.

## Proposed Tables

Minimal MVP tables:

- `automation_flows`
- `automation_runs`
- `webhook_endpoints`
- `automation_event_logs`

`automation_flows` fields:

- `id`
- `workspace_id`
- `name`
- `description`
- `status`: draft, active, paused, archived
- `trigger_type`
- `trigger_config` JSON
- `conditions` JSON
- `actions` JSON
- `created_by_membership_id`
- timestamps

`automation_runs` fields:

- `id`
- `workspace_id`
- `automation_id`
- `event_type`
- `resource_type`
- `resource_id`
- `status`: success, failed, skipped
- `input` JSON
- `output` JSON
- `error`
- timestamps

`webhook_endpoints` fields:

- `id`
- `workspace_id`
- `name`
- `url`
- `secret`
- `event_types` JSON
- `enabled`
- timestamps

## Execution Strategy

Phase 1 should execute synchronously after pipeline mutations with guardrails:

- max actions per automation
- max automations per event
- prevent infinite loops when action moves the same lead again
- write run history for every execution

Phase 2 can move execution to `apps/worker` with queue/event table.

## Loop Prevention

Every automation-triggered mutation should include metadata:

- `source: automation`
- `automationId`
- `runId`

When evaluating automations, skip flows already present in the current run chain.

## MVP Implementation Order

1. Create DB schema and migrations for flows/runs/webhooks/event logs.
2. Create API validators and CRUD for automations.
3. Add event dispatcher in pipeline service for `lead.created`, `lead.updated`, `lead.moved`, `lead.won`, `lead.lost`.
4. Implement action executor for `move_lead` and `call_webhook`.
5. Add `AutomationsPage` with list, create/edit form and run history drawer.
6. Add tests around `lead.moved -> move_lead` and `lead.moved -> call_webhook`.

## First Demo Automation

Example:

- Name: Move qualified leads to proposal
- Trigger: lead moved to stage `Qualified`
- Conditions: source equals `Website`
- Action: move lead to stage `Proposal`

External integration example:

- Trigger: lead moved to stage `Won`
- Action: call webhook with lead payload
