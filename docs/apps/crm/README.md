# Scalyns CRM

CRM product for Scalyns Workspace Platform.

Can be deployed standalone or inside the Workspace Platform.

## Location In Workspace

```txt
apps/crm-web/          → CRM frontend
packages/              → shared packages (required)
Dockerfile.crm-web.prod → standalone image
docs/apps/crm/         → CRM-specific docs
```

## Standalone Deploy

```bash
docker build -f Dockerfile.crm-web.prod -t scalyns-crm-web .
```

Requires a running Scalyns API instance.

## Related

- [Workspace Platform](https://github.com/matheusghygino/scalyns-workspace-platform)
- [ERP](https://github.com/matheusghygino/scalyns-erp)
