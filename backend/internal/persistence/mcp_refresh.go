package persistence

import (
	"context"
	"errors"
	"net/url"
	"time"

	"frame-space/backend/internal/identity"
	"github.com/go-oauth2/oauth2/v4"
	"github.com/go-oauth2/oauth2/v4/models"
	"github.com/jackc/pgx/v5"
)

var ErrOAuthRefreshInvalid = errors.New("invalid refresh grant")

type OAuthRefreshResult struct {
	Access    string
	Refresh   string
	Scope     string
	ExpiresIn int
}

// IssueRefreshGrant runs inside the same transaction that consumes the code.
// A client which did not register the refresh grant remains access-token only.
func (s *OAuthStore) IssueRefreshGrant(ctx context.Context, info oauth2.TokenInfo, resource string) (string, error) {
	if _, ok := ctx.Value(oauthTransactionKey{}).(pgx.Tx); !ok {
		return "", ErrInvalid
	}
	q := s.queries(ctx)
	var enabled bool
	if err := q.QueryRow(ctx, `SELECT refresh_enabled FROM mcp_oauth_clients WHERE id=$1 AND expires_at>now()`, info.GetClientID()).Scan(&enabled); err != nil {
		return "", err
	}
	if !enabled {
		return "", nil
	}
	if !identity.ValidToken(info.GetAccess()) || !ValidID(info.GetUserID()) || info.GetScope() == "" || resource == "" {
		return "", ErrInvalid
	}
	if _, err := q.Exec(ctx, `DELETE FROM mcp_oauth_grants WHERE user_id=$1 AND expires_at<=now()`, info.GetUserID()); err != nil {
		return "", err
	}
	grantID := identity.ID()
	var expires time.Time
	if err := q.QueryRow(ctx, `INSERT INTO mcp_oauth_grants(id,client_id,user_id,scope,resource,expires_at)
		VALUES($1,$2,$3,$4,$5,now()+interval '3 months') RETURNING expires_at`, grantID, info.GetClientID(), info.GetUserID(), info.GetScope(), resource).Scan(&expires); err != nil {
		return "", err
	}
	// Registration has a separate expiry; an authorized client must survive its grant.
	tag, err := q.Exec(ctx, `UPDATE mcp_oauth_clients SET expires_at=GREATEST(expires_at,$2) WHERE id=$1 AND expires_at>now()`, info.GetClientID(), expires)
	if err != nil {
		return "", err
	}
	if tag.RowsAffected() != 1 {
		return "", ErrInvalid
	}
	if err := s.attachAccessToGrant(ctx, info.GetAccess(), grantID); err != nil {
		return "", err
	}
	refresh := identity.Token()
	if _, err := q.Exec(ctx, `INSERT INTO mcp_oauth_refresh_tokens(token_hash,grant_id) VALUES($1,$2)`, identity.TokenHash(refresh), grantID); err != nil {
		return "", err
	}
	return refresh, nil
}

func (s *OAuthStore) attachAccessToGrant(ctx context.Context, access, grantID string) error {
	tag, err := s.queries(ctx).Exec(ctx, `UPDATE mcp_oauth_tokens SET grant_id=$2 WHERE token_hash=$1 AND kind='access' AND grant_id IS NULL`, identity.TokenHash(access), grantID)
	if err != nil {
		return err
	}
	if tag.RowsAffected() != 1 {
		return ErrInvalid
	}
	return nil
}

// RotateRefresh serializes with issuance and revocation for the same user/client.
// A consumed token presented again revokes its entire grant, including its access tokens.
func (s *OAuthStore) RotateRefresh(ctx context.Context, refresh, clientID, resource, expectedScope string) (OAuthRefreshResult, error) {
	var result OAuthRefreshResult
	if !identity.ValidToken(refresh) || clientID == "" || resource == "" || expectedScope == "" {
		return result, ErrOAuthRefreshInvalid
	}
	hash := identity.TokenHash(refresh)
	var userID string
	err := s.DB.Pool.QueryRow(ctx, `SELECT g.user_id::text FROM mcp_oauth_refresh_tokens r JOIN mcp_oauth_grants g ON g.id=r.grant_id
		WHERE r.token_hash=$1 AND g.client_id=$2 AND g.resource=$3`, hash, clientID, resource).Scan(&userID)
	if errors.Is(err, pgx.ErrNoRows) {
		return result, ErrOAuthRefreshInvalid
	}
	if err != nil {
		return result, err
	}
	replayed := false
	err = s.Transaction(ctx, "oauth-client:"+userID+":"+clientID, func(ctx context.Context) error {
		q := s.queries(ctx)
		var grantID, scope string
		var expires time.Time
		var consumed *time.Time
		err := q.QueryRow(ctx, `SELECT g.id::text,g.scope,g.expires_at,r.consumed_at
			FROM mcp_oauth_refresh_tokens r JOIN mcp_oauth_grants g ON g.id=r.grant_id
			JOIN users u ON u.id=g.user_id JOIN mcp_oauth_clients c ON c.id=g.client_id
			WHERE r.token_hash=$1 AND g.client_id=$2 AND g.resource=$3 AND g.user_id=$4
			AND g.revoked_at IS NULL AND g.expires_at>now() AND c.expires_at>now() AND c.refresh_enabled AND u.status='active'
			FOR UPDATE OF r,g`, hash, clientID, resource, userID).Scan(&grantID, &scope, &expires, &consumed)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrOAuthRefreshInvalid
		}
		if err != nil {
			return err
		}
		if scope != expectedScope {
			return ErrOAuthRefreshInvalid
		}
		if consumed != nil {
			if _, err := q.Exec(ctx, `UPDATE mcp_oauth_grants SET revoked_at=now() WHERE id=$1 AND revoked_at IS NULL`, grantID); err != nil {
				return err
			}
			replayed = true
			return nil
		}
		ttl := min(time.Hour, time.Until(expires))
		if ttl < time.Second {
			return ErrOAuthRefreshInvalid
		}
		tag, err := q.Exec(ctx, `UPDATE mcp_oauth_refresh_tokens SET consumed_at=now() WHERE token_hash=$1 AND consumed_at IS NULL`, hash)
		if err != nil {
			return err
		}
		if tag.RowsAffected() != 1 {
			return ErrOAuthRefreshInvalid
		}
		access := identity.Token()
		info := models.NewToken()
		info.SetClientID(clientID)
		info.SetUserID(userID)
		info.SetScope(scope)
		info.SetAccess(access)
		info.SetAccessCreateAt(time.Now().UTC())
		info.SetAccessExpiresIn(ttl)
		info.SetExtension(url.Values{"resource": {resource}})
		if err := s.Create(ctx, info); err != nil {
			return err
		}
		if err := s.attachAccessToGrant(ctx, access, grantID); err != nil {
			return err
		}
		next := identity.Token()
		if _, err := q.Exec(ctx, `INSERT INTO mcp_oauth_refresh_tokens(token_hash,grant_id) VALUES($1,$2)`, identity.TokenHash(next), grantID); err != nil {
			return err
		}
		result = OAuthRefreshResult{Access: access, Refresh: next, Scope: scope, ExpiresIn: int(ttl.Seconds())}
		return nil
	})
	if err != nil {
		return OAuthRefreshResult{}, err
	}
	if replayed {
		return OAuthRefreshResult{}, ErrOAuthRefreshInvalid
	}
	return result, nil
}

// RevokePresentedToken permits RFC 7009 revocation of either token type.
// A grant-bound access token revokes that grant; legacy tokens revoke only themselves.
func (s *OAuthStore) RevokePresentedToken(ctx context.Context, token, clientID string) error {
	if !identity.ValidToken(token) || clientID == "" {
		return nil
	}
	hash := identity.TokenHash(token)
	var userID, grantID string
	err := s.DB.Pool.QueryRow(ctx, `SELECT user_id,grant_id FROM (
		SELECT t.user_id::text,COALESCE(t.grant_id::text,'') FROM mcp_oauth_tokens t
		WHERE t.token_hash=$1 AND t.kind='access' AND t.client_id=$2
		UNION ALL
		SELECT g.user_id::text,g.id::text FROM mcp_oauth_refresh_tokens r
		JOIN mcp_oauth_grants g ON g.id=r.grant_id WHERE r.token_hash=$1 AND g.client_id=$2
	) AS credential(user_id,grant_id) LIMIT 1`, hash, clientID).Scan(&userID, &grantID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	return s.Transaction(ctx, "oauth-client:"+userID+":"+clientID, func(ctx context.Context) error {
		if grantID != "" {
			_, err := s.queries(ctx).Exec(ctx, `UPDATE mcp_oauth_grants SET revoked_at=now() WHERE id=$1 AND user_id=$2 AND client_id=$3 AND revoked_at IS NULL`, grantID, userID, clientID)
			return err
		}
		_, err := s.queries(ctx).Exec(ctx, `UPDATE mcp_oauth_tokens SET revoked_at=now() WHERE token_hash=$1 AND kind='access' AND client_id=$2 AND revoked_at IS NULL`, hash, clientID)
		return err
	})
}
