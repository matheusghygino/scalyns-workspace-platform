# Slack Local Test

This guide tests the native Slack connector locally before deploying to JSM production.

## Why A Tunnel Is Required

Slack cannot call `http://localhost:4000` on your machine. A tunnel creates a temporary public HTTPS URL and forwards requests to the local API.

Example:

```txt
Slack -> https://abc123.ngrok-free.app/connectors/slack/events -> http://localhost:4000/connectors/slack/events
```

## 1. Start The Local Apps

Run API and CRM in separate terminals:

```bash
pnpm --filter @scalyns/api dev
pnpm --filter @scalyns/crm-web dev
```

Expected URLs:

```txt
API: http://localhost:4000
CRM: http://localhost:3001
```

Check API health:

```bash
curl http://localhost:4000/health
```

## 2. Start Ngrok

Ngrok was installed with winget. If `ngrok` is not available in the current shell, use the installed executable path directly:

```powershell
& "C:\Users\Matheus\AppData\Local\Microsoft\WinGet\Packages\Ngrok.Ngrok_Microsoft.Winget.Source_8wekyb3d8bbwe\ngrok.exe" http 4000
```

Ngrok will print a forwarding URL like:

```txt
https://abc123.ngrok-free.app
```

Keep this terminal open while testing Slack.

## 3. Configure Slack App URLs

Use the ngrok HTTPS URL as the API base.

OAuth Redirect URL:

```txt
https://abc123.ngrok-free.app/connectors/slack/callback
```

Event Request URL:

```txt
https://abc123.ngrok-free.app/connectors/slack/events
```

You can print these from the repo with:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/slack-local-urls.ps1 -TunnelUrl https://abc123.ngrok-free.app
```

## 4. Configure Local Env

Update `.env` with values from the Slack app:

```env
SLACK_CLIENT_ID=
SLACK_CLIENT_SECRET=
SLACK_REDIRECT_URI=https://abc123.ngrok-free.app/connectors/slack/callback
SLACK_SIGNING_SECRET=
PUBLIC_APP_URL=http://localhost:3001
```

Restart the API after changing `.env`.

## 5. Connect Slack In CRM

Open:

```txt
http://localhost:3001?page=connectors
```

Add/connect the Slack connector and complete OAuth.

Then fill the connected connector config fields manually:

- Inbound lead channel ID
- Sales pipeline ID
- Sales stage ID
- Default owner membership ID
- Won lead channel ID

## 6. Get CRM IDs Manually

After logging in locally, use browser DevTools or API requests:

```txt
GET /pipelines
GET /pipelines/:id/stages
GET /memberships
```

Slack channel IDs are available from Slack channel details.

## 7. Test Inbound Lead Creation

In the configured Slack channel, send:

```txt
nome: Cliente Teste
numero: +1 555 999 8888
endereco: 123 Test St
```

Expected result:

- Contact created or reused by exact phone match.
- Lead created in the configured Sales pipeline/stage.
- Lead source is `Slack`.
- Slack metadata stored in lead custom fields.

## 8. Test Outbound Won Notification

Move any lead to a won stage.

Expected result:

- CRM posts a won-lead message to the configured won channel.
- If Slack posting fails, an audit log with `slack.lead_won_notification_failed` is recorded.

## Common Issues

- If Slack URL verification fails, confirm API is running and ngrok is still open.
- If OAuth fails, confirm `SLACK_REDIRECT_URI` matches Slack app redirect URL exactly.
- If events are ignored, confirm the message was posted in `Inbound lead channel ID` and includes `nome`, `numero`, `endereco`.
- If no lead is created, confirm `Sales pipeline ID` and `Sales stage ID` are valid for the workspace.
