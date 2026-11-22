package persistence

import (
	"context"
	"net/url"
	"testing"
	"time"

	"frame-space/backend/internal/identity"
	"github.com/go-oauth2/oauth2/v4/models"
)

func TestMCPRefreshMigrationPreservesExistingAccessTokens(t *testing.T) {
	db := testDB(t)
	ctx := context.Background()
	store := &OAuthStore{DB: db}
	client := &OAuthClient{ID: identity.Token(), Name: "legacy", RedirectURIs: []string{"https://client.example/callback"}}
	if err := store.RegisterClient(ctx, client); err != nil {
		t.Fatal(err)
	}
	legacy := identity.Token()
	info := models.NewToken()
	info.SetClientID(client.ID)
	info.SetUserID(testUserID)
	info.SetScope("canvases:read canvases:write generation:write")
	info.SetAccess(legacy)
	info.SetAccessCreateAt(time.Now())
	info.SetAccessExpiresIn(time.Hour)
	info.SetExtension(url.Values{"resource": {"https://studio.example/mcp"}})
	if err := store.Create(ctx, info); err != nil {
		t.Fatal(err)
	}
	// Recreate the prior schema only in testDB's isolated test schema.
	if _, err := db.Pool.Exec(ctx, `ALTER TABLE mcp_oauth_tokens DROP COLUMN grant_id;
		DROP TABLE mcp_oauth_refresh_tokens;
		DROP TABLE mcp_oauth_grants;
		ALTER TABLE mcp_oauth_clients DROP COLUMN refresh_enabled;
		DELETE FROM schema_migrations WHERE version='010_mcp_refresh.sql'`); err != nil {
		t.Fatal(err)
	}
	if err := db.migrate(ctx); err != nil {
		t.Fatal(err)
	}
	old, err := store.GetByAccess(ctx, legacy)
	if err != nil || old == nil || old.GetUserID() != testUserID {
		t.Fatal("migration invalidated an existing access token", err)
	}
	loaded, err := store.GetByID(ctx, client.ID)
	if err != nil || loaded == nil || loaded.(*OAuthClient).RefreshEnabled {
		t.Fatal("legacy client unexpectedly obtained refresh permission", err)
	}
}
