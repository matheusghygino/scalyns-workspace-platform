# Scalyns CRM UX/UI Refactor Plan

## Objective

Refactor the CRM UI into a more operational, consistent, readable and fast workspace without changing business rules or redesigning the product from scratch.

Decision priority:

1. Ease of use
2. Clarity
3. Operational speed
4. Consistency
5. Accessibility
6. Aesthetics

The target product should feel professional, clean, fast, operational, modern, trustworthy, dense enough for daily work, easy to scan and visually consistent.

## Product Direction

Preserve the Scalyns identity:

- Light application background
- Dark navy / black-blue emphasis areas
- White panels
- Neutral surfaces
- Clear borders
- Dark primary buttons
- Light sidebar
- Rounded cards, but less exaggerated than the current frequent `rounded-[28px]` and `rounded-2xl` usage

Avoid:

- Excessive glassmorphism
- Gradients everywhere
- Heavy shadows
- Slow decorative animation
- Neon styling
- Too many cards
- Oversized border radius
- Giant landing-page headings
- Decorative icon overload
- Generic AI SaaS template look
- Landing-page style screens inside operational modules

## Current Frontend Audit

### Structure

The CRM frontend is currently concentrated in `apps/crm-web/src` with page-level files and a large `app.tsx`.

Key files:

- `apps/crm-web/src/app.tsx`: app state, workspace context, login/invitation screens, sidebar, mobile nav, contacts, organizations, drawers, forms and shared local utilities.
- `apps/crm-web/src/pages/dashboard-page.tsx`: dashboard widgets, analytics filters, charts and report export.
- `apps/crm-web/src/pages/pipeline-page.tsx`: pipeline selection, kanban/list views, lead bulk actions, import/export, stage settings and lead drawers.
- `apps/crm-web/src/pages/email-accounts-page.tsx`: email account setup, inbox and 1:1 compose.
- `apps/crm-web/src/pages/email-marketing-page.tsx`: marketing templates, campaign builder, audience selection and analytics.
- `apps/crm-web/src/pages/inbox-page.tsx`: communication inbox workspace.
- `apps/crm-web/src/pages/work-requests-page.tsx`: work request list/kanban, filters, quick create, drawer and categories.
- `apps/crm-web/src/pages/activities-page.tsx`: activities, reminders, calendar/list views and activity modal.
- `apps/crm-web/src/pages/people-page.tsx`: people, teams, feedback, reviews and attendance with local i18n mapping.
- `apps/crm-web/src/pages/settings-page.tsx`: workspace, users, teams, roles, visibility, pipelines, fields and integrations.
- `apps/crm-web/src/pages/automations-page.tsx`: workflow builder and canvas.
- `apps/crm-web/src/pages/connectors-page.tsx`: integrations/connectors.
- `packages/ui/src/app-shell.tsx`: placeholder shell, not used as the CRM's real application shell.
- `packages/design-tokens/src/styles.css`: very small token set.
- `packages/config-tailwind/preset.cjs`: small Tailwind preset with limited colors, font and one radius token.

### Architecture Issues

- `app.tsx` is too large and mixes routing/page selection, layout, authentication states, contacts domain logic, organization domain logic, drawers and reusable primitives.
- CRM navigation is hard-coded inside `CRMLayout`; this makes IA changes harder and duplicates product structure in implementation details.
- Shared UI primitives exist mostly as local functions inside pages instead of reusable components.
- `packages/ui` does not yet contain the operational CRM components the app actually uses.
- Page files combine data fetching, state orchestration, rendering, local components, formatting helpers and API error helpers.
- The current URL navigation uses `?page=` and local state instead of a real router. This can remain short-term, but the navigation model should be isolated before deeper UI work.

### Design System Issues

- Tokens are incomplete. Current CSS variables cover only brand, canvas, panel, border, primary text and muted text.
- Tailwind preset defines only brand colors, surface colors, font family and `rounded-panel`.
- Radius usage is inconsistent: `rounded-lg`, `rounded-xl`, `rounded-2xl`, `rounded-3xl`, `rounded-[24px]`, `rounded-[28px]` and `rounded-panel` are mixed freely.
- Shadow usage is inconsistent: `shadow-sm`, `shadow-xl`, `shadow-2xl`, custom large mobile bottom shadows and workflow shadows are used without a scale.
- Dark header treatments differ by page. Dashboard and Activities use large gradient hero headers; other pages use plain white headers.
- Buttons, inputs, selects, tabs, badges and cards are mostly class strings repeated per page.
- Focus states are inconsistent and often rely only on border color changes.
- Density is inconsistent. Some modules are compact and operational, while dashboard/activities/automations lean toward large marketing-style panels.

### Component Duplication

Repeated local primitives found across pages:

- `Drawer` in `app.tsx` and `pipeline-page.tsx`.
- `Modal` in `people-page.tsx`, activities and dashboard implementations.
- `Card` in settings and remaining module-specific pages.
- `Field` in `app.tsx`, `pipeline-page.tsx`, settings and remaining module-specific pages.
- `Input` in dashboard, email, work requests, activities, people and settings.
- `MetricCard` in activities, work requests, people and jobber reconciliation.
- `EmptyState`, `Empty`, `EmptyMini` and centered states in multiple forms.
- Repeated table/list headers, row actions, pagination controls and filter bars.
- Repeated alert/success/error blocks with different visual treatments.
- Repeated status badges and channel/module badges.

These should be consolidated gradually after tokens are defined.

### Information Architecture Issues

Current sidebar groups are close to the desired direction but need restructuring:

- `COMMUNICATION` currently includes `Inbox` and `Email`, but `EmailPage` contains accounts, inbox, compose, templates and campaigns.
- There is no dedicated `MARKETING` group yet.
- Email marketing concepts are mixed with inbox/account setup concepts, which slows task discovery.
- Settings also contains integrations, while connectors have their own page. This overlap should be clarified.

Target sidebar:

- `HOME`: Dashboard
- `CRM`: Contacts, Pipeline
- `OPERATIONS`: Work Requests, Activities
- `TEAM`: People
- `COMMUNICATION`: Inbox, Email Accounts
- `MARKETING`: Email Marketing
- `AUTOMATION`: Workflows
- `ADMINISTRATION`: Settings, Integrations

### Page-Level Findings

#### Dashboard

- Strong visual impact, but the large gradient hero competes with operational metrics.
- Multiple export buttons in the hero reduce scan clarity.
- Widget cards need a consistent KPI/chart/table pattern.
- Filters need a reusable filter bar pattern and clearer applied-filter state.

#### Contacts / Organizations

- Implemented inside `app.tsx`, making it hard to maintain.
- Contains many responsibilities: list, search, pagination, import/export, bulk actions, custom fields, duplicate warnings, contact/organization forms and drawers.
- Table, filter, toolbar, drawer and form patterns should become reusable before major visual changes.
- Native `confirm` and `prompt` are used for destructive actions; these should become consistent confirmation dialogs later.

#### Pipeline

- Operationally important but dense and locally complex.
- Kanban/list switching is useful and should be preserved.
- Lead import/export, bulk delete, bulk move, stage settings and pipeline selection need clearer hierarchy.
- Lead drawer should align with the same entity drawer pattern used by contacts and work requests.
- Kanban should stay dense and fast; avoid oversized cards.

#### Work Requests

- Good operational model with quick views, filters, list/kanban and detail drawer.
- Needs standardized filter bar, quick create panel, status/priority badges and drawer layout.
- Should preserve optimistic status movement behavior.

#### Activities

- Uses a large dark/gradient header similar to dashboard.
- Reminders, todo panel, list/calendar views and modal need stronger hierarchy.
- Some labels remain hard-coded in English.
- Activity modal should use the same modal/drawer system as other modules.

#### Inbox

- Strong three-pane operational shape.
- Needs responsive behavior review because the three-column layout is hidden/collapsed only partially on smaller screens.
- Many labels are hard-coded English.
- Contact context panel should become a reusable side context pattern.

#### Email / Marketing

- `EmailPage` is overloaded with accounts, inbox, compose, templates and campaigns.
- Tabs use Portuguese labels mixed with English elsewhere.
- Marketing campaigns should move to a dedicated Marketing page/group.
- Email accounts should live under Communication as setup/administration for human inbox accounts.
- Campaign analytics KPIs should use the common KPI component.

#### People

- Uses its own local translation dictionary instead of the shared i18n system.
- Includes many HR/team submodules in one page; tabs are acceptable, but page hierarchy needs tightening.
- Modal/input/metric/empty primitives are local duplicates.

#### Settings

- Tabs cover many administration areas.
- Labels are mixed Portuguese/English and some Portuguese strings lack accents due ASCII-only source strings.
- `Settings > Integrations` overlaps with `Connectors`.
- Forms and cards should use shared primitives.

#### Automations

- Portuguese and English are mixed heavily.
- Workflow builder has unique canvas needs and should not be forced into generic page patterns, but headers, panels, buttons, badges and empty states should be standardized.
- Node cards use `rounded-3xl` and stronger shadows than the rest of the application.

### Internationalization Issues

- Shared `t()` exists in `@scalyns/sdk`, but multiple pages still hard-code strings.
- `people-page.tsx` uses a page-local `ptBR`/`enUS` dictionary.
- Email, Inbox, Settings and Automations have the most visible mixed-language labels.
- i18n cleanup should happen alongside UI refactors per module, not as one massive isolated pass.

### Accessibility Issues

- Focus states are not standardized.
- Some interactive card buttons rely heavily on visual styling without consistent aria context.
- Native `confirm`, `prompt` and `alert` interrupt flow and are not consistent with the app shell.
- Modals/drawers need a common focus management, escape handling and labeling strategy.
- Tables need consistent header semantics, selected-row states and keyboard-accessible row actions.

### Responsive Issues

- The shell has mobile header and bottom nav, but page layouts vary widely.
- Dense pages like Inbox, Pipeline, Contacts and Settings need explicit tablet/mobile patterns.
- Some pages use fixed viewport calculations like `h-[calc(100vh-132px)]` and large minimum heights that can constrain smaller screens.
- Tables need responsive alternatives or horizontal scroll patterns with clear affordances.

## Proposed Component System

Create reusable operational components in `packages/ui` or `apps/crm-web/src/components` first, then promote to `packages/ui` when stable. Prefer minimal components with predictable class APIs.

Initial primitives:

- `PageHeader`: eyebrow, title, description, primary actions, secondary actions, compact variant, optional dark variant.
- `PageToolbar`: search, filters, view switch, bulk actions and right-aligned actions.
- `Button`: variants `primary`, `secondary`, `ghost`, `danger`, `dangerSecondary`; sizes `sm`, `md`.
- `Input`, `Select`, `Textarea`, `Checkbox`, `Field`, `FieldGroup`.
- `Tabs` and `SegmentedControl`.
- `Card` and `Panel`: standard padding, border, radius and header slots.
- `KpiCard`: value, label, trend/tone, compact variant.
- `Badge`: status, priority, neutral, success, warning, danger, info.
- `Alert`: info, success, warning, error.
- `EmptyState`: title, description, action, compact/table variants.
- `LoadingState`: inline, table, page and panel variants.
- `DataTable`: header, rows, selection, row actions, empty/loading/error states.
- `Pagination`: page, page size, total and range copy.
- `Drawer`: entity detail/edit pattern with header, footer actions, sections and focus management.
- `Modal`: confirmation and form patterns.
- `ConfirmDialog`: replaces native `confirm` and destructive `prompt` over time.
- `FilterBar`: search, filter fields, applied chips and clear action.
- `EntitySummaryPanel`: reusable right-side context panel for Inbox/detail pages.

## Token Plan

Extend design tokens before broad page work:

- Color roles: canvas, panel, panel-muted, border, border-strong, text, text-muted, text-subtle, primary, primary-hover, danger, warning, success, info.
- Radius scale: `sm`, `md`, `lg`, `xl`, `panel`; avoid arbitrary `[24px]` and `[28px]` except where justified.
- Spacing scale for page gutters, panel padding and table density.
- Shadow scale: `none`, `sm`, `panel`, `overlay`; avoid repeated `shadow-2xl` in normal page content.
- Typography roles: page title, section title, body, meta, table header, badge.
- Focus ring token and keyboard-visible state.
- Z-index roles for header, sidebar, bottom nav, drawer, modal, toast.
- Breakpoints and layout constants for sidebar width, collapsed width, mobile header and bottom nav.

## Implementation Phases

### Phase 1: Audit Finalization And Design System Foundation

Scope:

- Expand design tokens.
- Establish shared component primitives.
- Define page header, toolbar, form, table, drawer, modal, alert, empty and loading patterns.
- Keep page behavior unchanged.
- Add a small internal component reference page only if it helps development; otherwise avoid extra surface area.

Validation:

- Lint
- Typecheck
- Build
- Desktop/tablet/mobile smoke pass
- Dark header treatment check
- Loading/empty/error state check
- Keyboard navigation spot check
- i18n spot check

### Phase 2: Navigation And App Shell

Scope:

- Move sidebar/navigation structure out of `app.tsx` into a dedicated config/component.
- Add `MARKETING` group.
- Rename `Email` destination to `Email Accounts` under `COMMUNICATION`.
- Add dedicated `Email Marketing` destination under `MARKETING`.
- Preserve current page-state navigation unless a router migration is explicitly chosen later.
- Improve mobile nav and sidebar density.
- Move login/invitation screens toward shared form primitives.

Validation:

- Lint
- Typecheck
- Build
- Desktop/tablet/mobile navigation pass
- Keyboard navigation for sidebar and mobile menu
- i18n nav labels

### Phase 3: CRM

Scope:

- Extract Contacts/Organizations from `app.tsx` into page/components.
- Standardize contacts and organizations table, toolbar, tabs, pagination, import/export actions and drawers.
- Standardize Pipeline page header, pipeline selector, kanban/list toolbar, lead table, lead cards, stage headers and lead drawer.
- Preserve lead movement, duplicate detection, import/export, custom fields and permissions.

Validation:

- Lint
- Typecheck
- Build
- Contacts desktop/tablet/mobile
- Pipeline kanban/list desktop/tablet/mobile
- Loading/empty/error states
- Keyboard navigation through tables/actions/drawers
- i18n labels

Current progress:

- Contacts/Organizations extracted from `app.tsx` into `apps/crm-web/src/pages/contacts-page.tsx` and partially standardized with shared primitives.
- Pipeline board header, search/actions toolbar, view switch, list pagination, banners, empty states, row actions, pipeline management view and core helper controls are partially standardized with shared primitives.
- Pipeline kanban/list movement, import/export, custom fields, bulk actions and permissions are preserved.

### Phase 4: Operations

Scope:

- Refactor Work Requests with shared header, toolbar, quick views, filter bar, status/priority badges, board/list and drawer.
- Refactor Activities with shared header, reminders panel, view switch, todo panel and modal/drawer pattern.
- Reduce oversized hero treatment while retaining clear dark emphasis where useful.
- Preserve optimistic updates and reminder behavior.

Validation:

- Lint
- Typecheck
- Build
- Work Requests board/list desktop/tablet/mobile
- Activities list/month/week desktop/tablet/mobile
- Loading/empty/error states
- Keyboard navigation
- i18n labels

Current progress:

- Work Requests received an initial shared-primitives pass for page header, primary actions, quick-view tabs, board/list tabs, search input, filter actions, alerts, empty states and status/priority badges.
- Work Requests board/list behavior, optimistic status movement, quick create, category manager, checklist and activity drawer flows are preserved.
- Activities received a shared-primitives pass for page header, metrics, search/filter actions, list/month/week tabs, pending/completed tabs, calendar controls, alerts, empty states, status badges, list row actions, the todo side panel, reminder settings panel, reminder popup, activity modal actions and the activity form.
- Activities list/calendar/reminder/modal behavior and existing API flows are preserved.

### Phase 5: Communication

Scope:

- Refactor Inbox as the primary communication workspace.
- Make Email Accounts a setup/admin page for human/shared/marketing-capable accounts, not campaigns.
- Standardize three-pane Inbox behavior and mobile/tablet fallbacks.
- Standardize conversation list, message bubbles, channel badges and CRM context panel.

Validation:

- Lint
- Typecheck
- Build
- Inbox desktop/tablet/mobile
- Email Accounts desktop/tablet/mobile
- Loading/empty/error states
- Keyboard navigation
- i18n labels

Current progress:

- Inbox received an initial shared-primitives pass for the header sync action, error alert, search input, channel/status filters, filter toggles, unread/needs-reply badges, channel badges and the reply composer.
- Inbox three-pane layout, conversation selection, provider sync and SMS reply flows are preserved.
- The former overloaded `EmailPage` received an initial shared-primitives pass during extraction and has now been removed after Email Accounts and Email Marketing received dedicated pages.
- Email accounts, inbox/compose, templates, campaigns, campaign analytics and Postal-related flows are preserved.
- Dedicated page entrypoints now exist for `EmailAccountsPage` and `EmailMarketingPage`; `app.tsx` routes to those pages directly and they no longer depend on the shared `EmailPage` wrapper.
- Email account types/provider presets were extracted to `email-account-model.ts`; account UI was extracted to `email-account-components.tsx`; the legacy account block was removed with the old shared wrapper.
- Email marketing template/campaign types and helpers were extracted to `email-marketing-model.ts`; `TemplatesTab`, `CampaignsTab`, audience selectors, campaign analytics KPIs and recipient table UI were extracted to `email-marketing-components.tsx`.
- Inbox/compose UI was extracted to `email-communication-components.tsx`; `EmailAccountsPage` now loads only accounts, Postal setup state and inbox threads needed for Communication.
- Communication polish pass aligned Email Accounts labels to Portuguese/ASCII, normalized account type labels, reduced oversized radius usage in inbox/message surfaces and kept inbox/compose flows intact.

### Phase 6: Marketing

Scope:

- Create dedicated Email Marketing page/group.
- Move campaigns, templates and campaign analytics out of the overloaded Email page.
- Keep Postal-managed marketing setup intact.
- Standardize campaign builder, audience selection, template management, KPIs and recipients table.
- Make delivery/open/click/bounce/complaint metrics clear and honest, especially open tracking limitations.

Validation:

- Lint
- Typecheck
- Build
- Campaign create/send/analytics desktop/tablet/mobile
- Loading/empty/error states
- Keyboard navigation
- i18n labels

Current progress:

- Email Marketing now has a dedicated navigation entrypoint and route with its own data loading for templates, campaigns, audience metadata and marketing account options.
- Marketing template model/helpers and `TemplatesTab` were extracted from `email-page.tsx` without changing API usage, Postal asset upload behavior or template create flow.
- `CampaignsTab`, campaign analytics KPIs, audience selection, CSV/manual recipient import UI and recipient result table were extracted from `email-page.tsx` into `email-marketing-components.tsx` without changing campaign API usage.
- `EmailAccountsPage` and `EmailMarketingPage` were split away from the temporary shared `EmailPage` wrapper; each route now loads and renders only its own data surface.
- The legacy overloaded `email-page.tsx` was removed after confirming no code imports remained.
- Marketing polish pass aligned Template/Marketing labels to Portuguese/ASCII, clarified campaign KPIs and replaced leftover oversized radius usage in the newly separated marketing/communication components.
- Latest validation after communication/marketing polish: `pnpm --filter @scalyns/crm-web typecheck`, `pnpm --filter @scalyns/crm-web lint` and `pnpm --filter @scalyns/crm-web build` passed; lint still reports existing `react-hooks/exhaustive-deps` warnings and build still reports the known large chunk warning.
- Next target: Phase 7 Team, Automation and Administration.

### Phase 7: Team, Automation And Administration

Scope:

- Refactor People page tabs, metrics, tables and modals using shared primitives.
- Move People local i18n into shared i18n.
- Refactor Automations shell, toolbar, side panels, node inspector and workflow list while preserving canvas-specific interactions.
- Refactor Settings and Integrations/Connectors to clarify administration structure.

Validation:

- Lint
- Typecheck
- Build
- People desktop/tablet/mobile
- Workflows desktop/tablet/mobile
- Settings/Integrations desktop/tablet/mobile
- Loading/empty/error states
- Keyboard navigation
- i18n labels

Current progress:

- Phase 7 started with People/Team because it had local i18n, local hero/tabs/metric styles and dense page-level duplication.
- People page hero was replaced with shared `PageHeader`, primary actions now use shared `Button`, tabs now use shared `Tabs`, and top metrics now use light operational metric cards instead of a dark gradient hero.
- Employee search/filter and Teams primary action received a small shared-primitives/radius pass while preserving all People, Team, feedback, review and attendance API flows.
- People modal shell, feedback form, attendance form, score breakdown, detail blocks and org cards received a small shared-primitives/radius pass; data entry and detail flows are preserved.
- Automations list shell received a shared-primitives pass for page header, primary create action, error alert, empty state, summary cards, workflow list container and template panel while leaving the full-screen builder/canvas interactions unchanged.
- Settings received a closing shared-primitives pass for page header, tabs, metrics, cards, alerts and remaining oversized radius in simple list items while preserving workspace, users, roles, visibility, pipelines, fields and integrations API flows.
- Latest validation after the Settings pass: `pnpm --filter @scalyns/crm-web typecheck`, `pnpm --filter @scalyns/crm-web lint` and `pnpm --filter @scalyns/crm-web build` passed; lint still reports existing `react-hooks/exhaustive-deps` warnings and build still reports the known large chunk warning.
- Phase 7 is complete enough for image/deployment preparation; remaining polish can continue in Phase 8 after the image is validated.

### Phase 8: Responsive Polish And Consistency Pass

Scope:

- Final cross-product density pass.
- Remove leftover arbitrary radius/shadow usage.
- Replace remaining native confirm/prompt/alert where practical.
- Standardize all empty/loading/error/success feedback.
- Verify mobile and tablet interaction paths for every primary module.
- Final i18n sweep.

Validation:

- Lint
- Typecheck
- Tests
- Build
- Desktop/tablet/mobile full pass
- Dark headers
- Loading/empty/error states
- Keyboard navigation
- i18n

## Marketing Product Roadmap

Email Marketing next steps:

- Split the surface into Campaigns, Templates, Statistics and Settings.
- Keep current backend contracts for the first sprint while improving product clarity.
- Add template creation modes: visual editor, code editor and plain text editor.
- Templates tab now has an operational header, template counters, search/status filtering, selectable library rows, generated/selected preview and text-template preview fallback.
- Visual template editor now uses editable blocks for title, text, image, button, divider and spacing, with add/remove/reorder controls and generated HTML/text output that preserves the current template API contract.
- Email templates now persist editor metadata with `editorType`, `designJson` and `previewText` so visual/block templates can be reconstructed later while `htmlBody` and `textBody` remain the delivery contract.
- Template library now surfaces `editorType` and `previewText`, and visual templates with saved `designJson.blocks` can be loaded back into the block editor as a starting point for a new version.
- Templates now support true edit/update flow via `PATCH /email/templates/:id` for visual, HTML and text templates, including status, variables and preview text.
- Template library now supports duplicate/copy and archive actions using existing template API contracts.
- Template archive now uses an inline confirmation state instead of native `window.confirm`.
- Template library now supports persisted folder names through `email_templates.folder_name`, folder assignment in create/edit forms and folder filtering in the library.
- Remaining template library gaps: cleaner action menus and pagination if the library grows.
- Campaigns first redesign added a light operational header, campaign KPIs, search, status filter, Email campaigns / Workflow campaigns switch, better campaign rows and actionable empty states.
- Campaign detail/results were separated into a dedicated panel with campaign header, performance summary, test-send controls, top clicked links, recipient table and empty states.
- Statistics tab now has aggregate campaign counters, recent campaign status list, selected campaign performance and top clicked links while continuing to use the current loaded campaign analytics contract.
- Settings tab now has an operational header, sender preference cards, tracking/compliance checklist, campaign defaults preview, delivery queue operation and workflow campaign suggestion cards without introducing fake persistence.
- Workflow campaign cards now open Automations with marketing-specific starter graphs via `automationTemplate` URL context, including lead-stage, new-contact and inactive-customer email flows.
- Automations builder now shows a Marketing workflow context banner when opened from Marketing, with checklist pills for email node, sending account and template/content configuration.
- Template library now has `Usar em workflow`, opening Automations with the selected template preconfigured on the `send_email` node through `emailTemplateId` URL context.
- Campaigns now support full edit via `PATCH /email/campaigns/:id`, a dedicated `POST /email/campaigns/:id/cancel` endpoint that cancels pending recipients/jobs, and a `cancelled` status badge/filter.
- Added a warmup guard (default 50 recipients, `EMAIL_MARKETING_MAX_RECIPIENTS`) enforced in the backend and surfaced in the frontend wizard and detail panel to prevent accidental bulk sends.
- Move campaign analytics into a dedicated Statistics experience instead of mixing it into the campaign list.
- Add Settings for sender preferences, tracking defaults, footer/unsubscribe defaults and workflow campaign guidance.
- Connect workflow campaigns to Automations with guided entry points after the email campaign UX is stable.

Future Marketing modules:

- Midia Planner: plan social posts, schedule content and track social metrics from the CRM.
- Reviews / Reputation: monitor and respond to Google Business Profile reviews.
- Brand Assets: manage logo, colors, fonts, social links and reusable marketing blocks.
- Tracking & Links: create trackable links, UTMs and trigger links for emails, automations and social posts.

## Migration Strategy

- Do not rewrite all pages at once.
- Start with tokens and a small set of primitives.
- Refactor one module at a time and keep behavior unchanged unless a UX issue requires a small behavior change.
- Prefer extraction before restyling in the most complex files.
- Keep business rules, API contracts and persisted data unchanged.
- Avoid compatibility layers unless there is an external or persisted consumer.
- Keep every phase buildable and deployable.

## Risks

- `app.tsx` extraction may touch many contact/organization behaviors; preserve duplicate warnings, import/export and custom fields carefully.
- Email/Marketing separation could accidentally change campaign API usage; keep backend contracts unchanged.
- Workflow canvas has custom interaction needs; over-standardizing it could hurt usability.
- i18n migration can become too broad; handle per module during UI refactor.
- Responsive fixes may reveal hidden layout assumptions in fixed-height pages.
- Replacing native confirmations requires careful destructive-action safeguards.

## Definition Of Done Per Phase

- No known behavior regressions.
- No new mixed-language labels in refactored surfaces.
- Shared primitives used where applicable.
- Page remains operationally dense and scannable.
- Desktop, tablet and mobile paths are usable.
- Loading, empty, error and success states exist and match the shared system.
- Keyboard navigation is not worse than before and is improved for new shared modals/drawers.
- Lint, typecheck, tests when available and build pass.
