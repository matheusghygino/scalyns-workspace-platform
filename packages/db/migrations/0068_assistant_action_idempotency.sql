ALTER TABLE assistant_actions ADD COLUMN idempotency_key uuid;
CREATE UNIQUE INDEX assistant_actions_mcp_idempotency_idx
  ON assistant_actions(workspace_id, user_id, membership_id, idempotency_key)
  WHERE channel = 'mcp' AND idempotency_key IS NOT NULL;
