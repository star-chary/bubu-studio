package server

import (
	"bytes"
	"context"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"time"

	"frame-space/backend/internal/persistence"
	"github.com/gin-gonic/gin"
	"github.com/gorilla/websocket"
)

type canvasSaveMessage struct {
	Type      string          `json:"type"`
	RequestID string          `json:"requestId"`
	CSRFToken string          `json:"csrfToken"`
	Payload   json.RawMessage `json:"payload"`
}

func canvasSaveSocket(db *persistence.Store, cfg AuthConfig) gin.HandlerFunc {
	return func(c *gin.Context) {
		upgrade := websocket.Upgrader{CheckOrigin: func(r *http.Request) bool {
			return r.Header.Get("Origin") != "" && cfg.originAllowed(c)
		}}
		conn, err := upgrade.Upgrade(c.Writer, c.Request, nil)
		if err != nil {
			return
		}
		defer conn.Close()
		conn.SetReadLimit((2 << 20) + 1024)
		resetDeadline := func(string) error { return conn.SetReadDeadline(time.Now().Add(90 * time.Second)) }
		if resetDeadline("") != nil {
			return
		}
		conn.SetPongHandler(resetDeadline)
		done := make(chan struct{})
		defer close(done)
		go func() {
			ticker := time.NewTicker(35 * time.Second)
			defer ticker.Stop()
			for {
				select {
				case <-done:
					return
				case <-ticker.C:
					if conn.WriteControl(websocket.PingMessage, nil, time.Now().Add(5*time.Second)) != nil {
						conn.Close()
						return
					}
				}
			}
		}()
		for {
			kind, data, err := conn.ReadMessage()
			if err != nil || kind != websocket.TextMessage {
				return
			}
			var msg canvasSaveMessage
			if json.Unmarshal(data, &msg) != nil || msg.Type != "save" || !persistence.ValidID(msg.RequestID) {
				return
			}
			ctx, cancel := context.WithTimeout(c.Request.Context(), 12*time.Second)
			reply, closeAfter := handleCanvasSave(ctx, db, c.Param("canvasId"), c.GetString("userID"), c.GetString("sessionToken"), msg)
			cancel()
			reply["requestId"] = msg.RequestID
			conn.SetWriteDeadline(time.Now().Add(5 * time.Second))
			if conn.WriteJSON(reply) != nil || closeAfter {
				return
			}
		}
	}
}

func handleCanvasSave(ctx context.Context, db *persistence.Store, canvasID, userID, token string, msg canvasSaveMessage) (gin.H, bool) {
	failure := func(err error) gin.H {
		status, code, message := persistenceProblem(err)
		return gin.H{"type": "error", "status": status, "code": code, "message": message}
	}
	session, err := db.Session(ctx, token, false)
	if errors.Is(err, persistence.ErrSession) {
		return gin.H{"type": "error", "status": 401, "code": "AUTH_REQUIRED", "message": "登录已过期，请重新登录。"}, true
	}
	if err != nil {
		return failure(err), false
	}
	if session.User.ID != userID || subtle.ConstantTimeCompare([]byte(session.CSRFToken), []byte(msg.CSRFToken)) != 1 {
		return gin.H{"type": "error", "status": 403, "code": "CSRF_INVALID", "message": "登录状态已变化，请重新登录。"}, true
	}
	var body struct {
		Version  *int64               `json:"version"`
		Snapshot persistence.Snapshot `json:"snapshot"`
	}
	dec := json.NewDecoder(bytes.NewReader(msg.Payload))
	dec.DisallowUnknownFields()
	if len(msg.Payload) > 2<<20 || dec.Decode(&body) != nil || dec.Decode(&struct{}{}) != io.EOF ||
		body.Version == nil || *body.Version < 0 || body.Snapshot.Validate() != nil {
		return failure(persistence.ErrInvalid), false
	}
	if _, err := db.Session(ctx, token, true); err != nil {
		return failure(err), true
	}
	next, err := db.SaveOrConfirmCanvas(ctx, canvasID, userID, *body.Version, body.Snapshot)
	if err != nil {
		return failure(err), false
	}
	return gin.H{"type": "saved", "version": next}, false
}
