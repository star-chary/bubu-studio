package server

import (
	"context"
	"encoding/json"
	"net/url"
	"strings"
	"sync"
	"testing"
	"time"

	"frame-space/backend/internal/identity"
	"github.com/modelcontextprotocol/go-sdk/mcp"
	xoauth2 "golang.org/x/oauth2"
)

type refreshTokens struct {
	Access    string `json:"access_token"`
	Refresh   string `json:"refresh_token"`
	ExpiresIn int    `json:"expires_in"`
	Scope     string `json:"scope"`
}

func setupRefreshMCP(t *testing.T) *mcpHarness {
	t.Helper()
	f := setupMCP(t)
	w := f.json("/oauth/register", map[string]any{
		"client_name": "refresh client", "redirect_uris": []string{"https://client.example.test/callback"},
		"token_endpoint_auth_method": "none", "grant_types": []string{"authorization_code", "refresh_token"},
	})
	assertStatus(t, w, 201)
	var client struct {
		ID string `json:"client_id"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &client); err != nil || client.ID == "" {
		t.Fatal("refresh client registration failed")
	}
	f.clientID = client.ID
	return f
}

func (f *mcpHarness) issueRefreshTokens(t *testing.T) refreshTokens {
	t.Helper()
	verifier := identity.Token()
	code := f.code(t, verifier)
	w := f.request("POST", "/oauth/token", f.exchange(code, verifier), nil, nil)
	assertStatus(t, w, 200)
	var token refreshTokens
	if err := json.Unmarshal(w.Body.Bytes(), &token); err != nil || !identity.ValidToken(token.Access) || !identity.ValidToken(token.Refresh) || token.ExpiresIn != 3600 || token.Scope != mcpScope {
		t.Fatal("invalid issued token response")
	}
	return token
}

func (f *mcpHarness) refreshForm(token string) url.Values {
	return url.Values{"grant_type": {"refresh_token"}, "client_id": {f.clientID}, "refresh_token": {token}, "resource": {f.url + "/mcp"}}
}

func (f *mcpHarness) refreshTokens(t *testing.T, refresh string) refreshTokens {
	t.Helper()
	w := f.request("POST", "/oauth/token", f.refreshForm(refresh), nil, nil)
	assertStatus(t, w, 200)
	var token refreshTokens
	if err := json.Unmarshal(w.Body.Bytes(), &token); err != nil || !identity.ValidToken(token.Access) || !identity.ValidToken(token.Refresh) || token.ExpiresIn < 3590 || token.ExpiresIn > 3600 || token.Scope != mcpScope {
		t.Fatal("invalid refreshed token response")
	}
	return token
}

func TestMCPRefreshRotationBindingAndReplay(t *testing.T) {
	f := setupRefreshMCP(t)
	ctx := context.Background()
	if _, err := f.db.Pool.Exec(ctx, `UPDATE mcp_oauth_clients SET expires_at=now()+interval '1 day' WHERE id=$1`, f.clientID); err != nil {
		t.Fatal(err)
	}
	first := f.issueRefreshTokens(t)
	var grantID string
	var expires, clientExpires time.Time
	var correctLifetime bool
	if err := f.db.Pool.QueryRow(ctx, `SELECT g.id::text,g.expires_at,c.expires_at,g.expires_at=g.created_at+interval '3 months'
		FROM mcp_oauth_refresh_tokens r JOIN mcp_oauth_grants g ON g.id=r.grant_id
		JOIN mcp_oauth_clients c ON c.id=g.client_id WHERE r.token_hash=$1`, identity.TokenHash(first.Refresh)).Scan(&grantID, &expires, &clientExpires, &correctLifetime); err != nil || !correctLifetime || clientExpires.Before(expires) {
		t.Fatalf("grant lifetime or client expiry incorrect: %v", err)
	}
	var credentialLeak bool
	if err := f.db.Pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM mcp_oauth_tokens WHERE metadata::text LIKE '%' || $1 || '%' OR metadata::text LIKE '%' || $2 || '%') OR EXISTS(SELECT 1 FROM mcp_oauth_refresh_tokens WHERE token_hash=$2)`, first.Access, first.Refresh).Scan(&credentialLeak); err != nil || credentialLeak {
		t.Fatalf("credential stored without hashing: %v", err)
	}
	for _, change := range []struct{ key, value string }{{"client_id", identity.Token()}, {"resource", "https://other.example/mcp"}, {"scope", "users:read"}} {
		form := f.refreshForm(first.Refresh)
		form.Set(change.key, change.value)
		assertStatus(t, f.request("POST", "/oauth/token", form, nil, nil), 400)
	}
	// Existing OAuth libraries may omit the resource on refresh; the saved grant binds it.
	form := f.refreshForm(first.Refresh)
	form.Del("resource")
	w := f.request("POST", "/oauth/token", form, nil, nil)
	assertStatus(t, w, 200)
	var next refreshTokens
	if err := json.Unmarshal(w.Body.Bytes(), &next); err != nil || !identity.ValidToken(next.Access) || !identity.ValidToken(next.Refresh) || next.Refresh == first.Refresh || next.Access == first.Access {
		t.Fatal("refresh did not rotate credentials")
	}
	var newGrant string
	var newExpires time.Time
	if err := f.db.Pool.QueryRow(ctx, `SELECT g.id::text,g.expires_at FROM mcp_oauth_refresh_tokens r JOIN mcp_oauth_grants g ON g.id=r.grant_id WHERE r.token_hash=$1`, identity.TokenHash(next.Refresh)).Scan(&newGrant, &newExpires); err != nil || newGrant != grantID || !newExpires.Equal(expires) {
		t.Fatalf("rotation changed absolute grant expiration: %v", err)
	}
	if _, err := f.sdkClient(t, next.Access).ListTools(ctx, nil); err != nil {
		t.Fatal("refreshed access token was rejected", err)
	}
	separate := f.issueRefreshTokens(t)
	assertStatus(t, f.request("POST", "/oauth/token", f.refreshForm(first.Refresh), nil, nil), 400)
	assertStatus(t, f.request("POST", "/mcp", nil, nil, map[string]string{"Authorization": "Bearer " + next.Access}), 401)
	assertStatus(t, f.request("POST", "/oauth/token", f.refreshForm(next.Refresh), nil, nil), 400)
	if _, err := f.sdkClient(t, separate.Access).ListTools(ctx, nil); err != nil {
		t.Fatal("replay revoked an unrelated authorization", err)
	}
	_ = f.refreshTokens(t, separate.Refresh)
}

func TestMCPSDKAutomaticallyRefreshesExpiredAccess(t *testing.T) {
	f := setupRefreshMCP(t)
	issued := f.issueRefreshTokens(t)
	ctx := context.Background()
	config := xoauth2.Config{ClientID: f.clientID, Endpoint: xoauth2.Endpoint{TokenURL: f.url + "/oauth/token", AuthStyle: xoauth2.AuthStyleInParams}}
	source := config.TokenSource(ctx, &xoauth2.Token{AccessToken: issued.Access, RefreshToken: issued.Refresh, TokenType: "Bearer", Expiry: time.Now().Add(-time.Minute)})
	client := mcp.NewClient(&mcp.Implementation{Name: "automatic-refresh-test", Version: "1.0.0"}, nil)
	session, err := client.Connect(ctx, &mcp.StreamableClientTransport{Endpoint: f.url + "/mcp", HTTPClient: xoauth2.NewClient(ctx, source)}, nil)
	if err != nil {
		t.Fatal("SDK could not connect after automatic refresh", err)
	}
	t.Cleanup(func() { _ = session.Close() })
	list, err := session.ListTools(ctx, nil)
	if err != nil || len(list.Tools) != 10 {
		t.Fatal("SDK could not list tools using the renewed token", err)
	}
	newToken, err := source.Token()
	if err != nil || newToken.AccessToken == issued.Access || newToken.RefreshToken == issued.Refresh || !identity.ValidToken(newToken.RefreshToken) {
		t.Fatal("SDK did not retain the rotated token")
	}
}

func TestMCPRefreshExpiryStatusAndRevocation(t *testing.T) {
	f := setupRefreshMCP(t)
	ctx := context.Background()
	first := f.issueRefreshTokens(t)
	if _, err := f.db.Pool.Exec(ctx, `UPDATE users SET status='disabled' WHERE id=$1`, f.user.session.User.ID); err != nil {
		t.Fatal(err)
	}
	assertStatus(t, f.request("POST", "/oauth/token", f.refreshForm(first.Refresh), nil, nil), 400)
	if _, err := f.db.Pool.Exec(ctx, `UPDATE users SET status='active' WHERE id=$1`, f.user.session.User.ID); err != nil {
		t.Fatal(err)
	}
	next := f.refreshTokens(t, first.Refresh)
	// The long-lived grant remains visible after every access token has expired.
	if _, err := f.db.Pool.Exec(ctx, `UPDATE mcp_oauth_tokens SET expires_at=now()-interval '1 second' WHERE user_id=$1 AND kind='access'`, f.user.session.User.ID); err != nil {
		t.Fatal(err)
	}
	page := f.request("GET", "/oauth/connections", nil, f.user, nil)
	assertStatus(t, page, 200)
	if !strings.Contains(page.Body.String(), "refresh client") {
		t.Fatal("active refresh authorization disappeared from connections")
	}
	latest := f.refreshTokens(t, next.Refresh)
	// A mismatched public client cannot revoke someone else's grant.
	assertStatus(t, f.request("POST", "/oauth/revoke", url.Values{"token": {latest.Refresh}, "client_id": {identity.Token()}}, nil, nil), 200)
	if _, err := f.sdkClient(t, latest.Access).ListTools(ctx, nil); err != nil {
		t.Fatal("wrong client revoked the grant", err)
	}
	assertStatus(t, f.request("POST", "/oauth/connections", url.Values{"client_id": {f.clientID}, "csrf_token": {f.user.session.CSRFToken}}, f.user, nil), 303)
	assertStatus(t, f.request("POST", "/mcp", nil, nil, map[string]string{"Authorization": "Bearer " + latest.Access}), 401)
	assertStatus(t, f.request("POST", "/oauth/token", f.refreshForm(latest.Refresh), nil, nil), 400)

	revokedViaToken := f.issueRefreshTokens(t)
	assertStatus(t, f.request("POST", "/oauth/revoke", url.Values{"token": {revokedViaToken.Refresh}, "client_id": {f.clientID}}, nil, nil), 200)
	assertStatus(t, f.request("POST", "/mcp", nil, nil, map[string]string{"Authorization": "Bearer " + revokedViaToken.Access}), 401)
	assertStatus(t, f.request("POST", "/oauth/token", f.refreshForm(revokedViaToken.Refresh), nil, nil), 400)

	nearExpiry := f.issueRefreshTokens(t)
	if _, err := f.db.Pool.Exec(ctx, `UPDATE mcp_oauth_grants SET expires_at=now()+interval '30 seconds' WHERE id=(SELECT grant_id FROM mcp_oauth_refresh_tokens WHERE token_hash=$1)`, identity.TokenHash(nearExpiry.Refresh)); err != nil {
		t.Fatal(err)
	}
	response := f.request("POST", "/oauth/token", f.refreshForm(nearExpiry.Refresh), nil, nil)
	assertStatus(t, response, 200)
	var limited refreshTokens
	if err := json.Unmarshal(response.Body.Bytes(), &limited); err != nil || limited.ExpiresIn <= 0 || limited.ExpiresIn > 30 {
		t.Fatal("access token exceeded the remaining grant lifetime")
	}

	expired := f.issueRefreshTokens(t)
	if _, err := f.db.Pool.Exec(ctx, `UPDATE mcp_oauth_grants SET expires_at=now()-interval '1 second' WHERE id=(SELECT grant_id FROM mcp_oauth_refresh_tokens WHERE token_hash=$1)`, identity.TokenHash(expired.Refresh)); err != nil {
		t.Fatal(err)
	}
	assertStatus(t, f.request("POST", "/oauth/token", f.refreshForm(expired.Refresh), nil, nil), 400)
	assertStatus(t, f.request("POST", "/mcp", nil, nil, map[string]string{"Authorization": "Bearer " + expired.Access}), 401)
}

func TestMCPRefreshConcurrentReuseRevokesGrant(t *testing.T) {
	f := setupRefreshMCP(t)
	token := f.issueRefreshTokens(t)
	results := make(chan struct {
		status int
		access string
	}, 2)
	var wg sync.WaitGroup
	for range 2 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			w := f.request("POST", "/oauth/token", f.refreshForm(token.Refresh), nil, nil)
			var response refreshTokens
			_ = json.Unmarshal(w.Body.Bytes(), &response)
			results <- struct {
				status int
				access string
			}{w.Code, response.Access}
		}()
	}
	wg.Wait()
	close(results)
	var success, invalid int
	var newAccess string
	for result := range results {
		switch result.status {
		case 200:
			success++
			newAccess = result.access
		case 400:
			invalid++
		default:
			t.Fatalf("unexpected concurrent refresh status: %d", result.status)
		}
	}
	if success != 1 || invalid != 1 || !identity.ValidToken(newAccess) {
		t.Fatalf("concurrent refresh results: success=%d invalid=%d", success, invalid)
	}
	assertStatus(t, f.request("POST", "/mcp", nil, nil, map[string]string{"Authorization": "Bearer " + newAccess}), 401)
}

func TestMCPRefreshIssuanceRollsBackWithFailedCodeExchange(t *testing.T) {
	f := setupRefreshMCP(t)
	ctx := context.Background()
	verifier := identity.Token()
	code := f.code(t, verifier)
	if _, err := f.db.Pool.Exec(ctx, `ALTER TABLE mcp_oauth_refresh_tokens RENAME TO unavailable_refresh_tokens`); err != nil {
		t.Fatal(err)
	}
	assertStatus(t, f.request("POST", "/oauth/token", f.exchange(code, verifier), nil, nil), 503)
	if _, err := f.db.Pool.Exec(ctx, `ALTER TABLE unavailable_refresh_tokens RENAME TO mcp_oauth_refresh_tokens`); err != nil {
		t.Fatal(err)
	}
	w := f.request("POST", "/oauth/token", f.exchange(code, verifier), nil, nil)
	assertStatus(t, w, 200)
	var tokens refreshTokens
	if err := json.Unmarshal(w.Body.Bytes(), &tokens); err != nil || !identity.ValidToken(tokens.Refresh) {
		t.Fatal("failed issuance consumed the authorization code")
	}
}
