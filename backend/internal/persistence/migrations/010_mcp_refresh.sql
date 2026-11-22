-- Long-lived OAuth grants remain separate from browser sessions and canvas data.
ALTER TABLE mcp_oauth_clients ADD COLUMN refresh_enabled boolean NOT NULL DEFAULT false;

CREATE TABLE mcp_oauth_grants (
    id uuid PRIMARY KEY,
    client_id text NOT NULL REFERENCES mcp_oauth_clients(id) ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    scope text NOT NULL,
    resource text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    revoked_at timestamptz
);
CREATE INDEX mcp_oauth_grants_user_client ON mcp_oauth_grants(user_id, client_id);
CREATE INDEX mcp_oauth_grants_expiry ON mcp_oauth_grants(expires_at);

-- Keep consumed hashes until the grant expires so reuse can revoke that grant.
CREATE TABLE mcp_oauth_refresh_tokens (
    token_hash text PRIMARY KEY,
    grant_id uuid NOT NULL REFERENCES mcp_oauth_grants(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    consumed_at timestamptz
);
CREATE INDEX mcp_oauth_refresh_tokens_grant ON mcp_oauth_refresh_tokens(grant_id);

-- NULL preserves the behavior of access tokens issued before this migration.
ALTER TABLE mcp_oauth_tokens ADD COLUMN grant_id uuid REFERENCES mcp_oauth_grants(id) ON DELETE CASCADE;
CREATE INDEX mcp_oauth_tokens_grant ON mcp_oauth_tokens(grant_id);
