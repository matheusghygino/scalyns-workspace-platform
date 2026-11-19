# Assistant Automation and Campaign Tools v1.14.0-rc.7

## Images

- API and worker: `matheushygino/scalyns-api:v1.14.0-rc.7`
- MCP server: `matheushygino/scalyns-mcp-server:v0.3.5`
- MCP gateway: `matheushygino/scalyns-mcp-gateway:v0.2.3`

## Dedicated MCP tools

Automation and campaign actions now use dedicated MCP tools instead of relying on
the generic confirmed-action union:

- `crm_prepare_automation_create`, `crm_prepare_automation_update`,
  `crm_prepare_automation_activate`, `crm_prepare_automation_pause`,
  `crm_prepare_automation_archive`
- `crm_prepare_email_campaign_create`, `crm_prepare_email_campaign_update`,
  `crm_prepare_email_campaign_cancel`
- `crm_prepare_sms_campaign_create`, `crm_prepare_sms_campaign_update`,
  `crm_prepare_sms_campaign_cancel`

Every prepare tool persists a preview and is applied with the existing
`crm_apply_confirmed_action` tool after explicit user confirmation.

## Read and preflight tools

- `crm_get_automation`
- `crm_list_email_campaigns`, `crm_get_email_campaign`,
  `crm_estimate_email_campaign`
- `crm_list_sms_campaigns`, `crm_get_sms_campaign`,
  `crm_estimate_sms_campaign`

## Automation safety

- Activation validates the restricted definition, the Quo channel connection,
  `sms.send` integration use, sender format and email account SMTP configuration.
- Automated SMS delivery now respects `contact_sms_preferences.marketing_opt_out`
  and skips opted-out contacts instead of sending.
- Automation creation and campaign creation remain drafts; activation and
  cancellation are separate confirmed actions.

## Upgrade

Update the API and worker, the MCP server and the gateway together. Existing
`crm.actions.write` consent keeps working; recreate the ChatGPT connection only
if the tool catalog does not refresh after the deploy.
