# Scalyns ERP

ERP product for Scalyns Workspace Platform.

Can be deployed standalone or inside the Workspace Platform.

## Location In Workspace

```txt
apps/erp-web/          → ERP frontend
packages/              → shared packages (required)
Dockerfile.erp-web.prod → standalone image
docs/apps/erp/         → ERP-specific docs
```

## Standalone Deploy

```bash
docker build -f Dockerfile.erp-web.prod -t scalyns-erp-web .
```

Requires a running Scalyns API instance.

## Related

- [Workspace Platform](https://github.com/matheusghygino/scalyns-workspace-platform)
- [CRM](https://github.com/matheusghygino/scalyns-crm)
