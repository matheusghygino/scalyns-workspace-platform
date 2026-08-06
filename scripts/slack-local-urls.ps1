param(
  [Parameter(Mandatory = $true)]
  [string]$TunnelUrl
)

$base = $TunnelUrl.TrimEnd('/')

"Slack OAuth Redirect URL:"
"$base/connectors/slack/callback"
""
"Slack Event Request URL:"
"$base/connectors/slack/events"
""
"Local .env values:"
"SLACK_REDIRECT_URI=$base/connectors/slack/callback"
"PUBLIC_APP_URL=http://localhost:3001"
