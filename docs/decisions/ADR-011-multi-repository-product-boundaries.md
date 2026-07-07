# ADR-011: Multi-Repository Product Boundaries

## Status

Accepted

## Context

Scalyns Workspace Platform is evolving from one implementation workspace into a multi-product ecosystem.

CRM, ERP and Workspace Platform must behave as distinct software products. Each product should be able to evolve, release and eventually live in its own GitHub repository.

## Decision

The target repository model is:

- `scalyns-workspace-platform`
- `scalyns-crm`
- `scalyns-erp`
- optional `scalyns-packages` for shared packages

The Workspace Platform repository owns the shell, app launcher, workspace core and integration rules.

CRM owns CRM screens, CRM product docs, CRM domain rules and CRM releases.

ERP owns ERP screens, ERP product docs, ERP domain rules and ERP releases.

Shared functionality must be exposed through shared packages or API contracts, not direct imports from another app internals.

## Consequences

- ERP docs live under `docs/apps/erp`.
- Future CRM docs should move under `docs/apps/crm`.
- New app docs should not be mixed into CRM docs.
- Cross-app behavior must be specified through integration docs and contracts.
- Code should be written with extraction in mind even if it temporarily lives in the integration workspace.

## Related Documents

- [Repository Strategy](../architecture/10-repository-strategy.md)
- [Cross-App Data Sharing](../architecture/09-cross-app-data-sharing.md)
- [ERP Architecture](../apps/erp/architecture/08-erp-architecture.md)
