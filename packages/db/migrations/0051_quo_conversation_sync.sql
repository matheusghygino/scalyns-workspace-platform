ALTER TABLE communication_conversations ADD COLUMN sync_state jsonb NOT NULL DEFAULT '{}'::jsonb;
--> statement-breakpoint
CREATE INDEX communication_calls_conversation_started_index ON communication_calls(conversation_id, started_at);
--> statement-breakpoint
WITH activity AS (
  SELECT workspace_id, connector_config_id, conversation_id, max(coalesce(sent_at, received_at, created_at)) AS occurred_at
  FROM communication_messages WHERE conversation_id IS NOT NULL GROUP BY workspace_id, connector_config_id, conversation_id
  UNION ALL
  SELECT workspace_id, connector_config_id, conversation_id, max(coalesce(started_at, created_at)) AS occurred_at
  FROM communication_calls WHERE conversation_id IS NOT NULL GROUP BY workspace_id, connector_config_id, conversation_id
), latest AS (
  SELECT workspace_id, connector_config_id, conversation_id, max(occurred_at) AS occurred_at
  FROM activity GROUP BY workspace_id, connector_config_id, conversation_id
)
UPDATE communication_conversations AS c
SET last_activity_at = greatest(c.last_activity_at, latest.occurred_at)
FROM latest
WHERE c.id = latest.conversation_id AND c.workspace_id = latest.workspace_id
  AND c.connector_config_id IS NOT DISTINCT FROM latest.connector_config_id
  AND (c.last_activity_at IS NULL OR c.last_activity_at < latest.occurred_at);
