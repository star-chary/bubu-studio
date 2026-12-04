package server

import (
	"context"
	"errors"
	"log"
	"mime"
	"net/http"
	"strings"
	"sync"
	"time"

	"frame-space/backend/internal/identity"
	"frame-space/backend/internal/persistence"
	"frame-space/backend/internal/storage"
	"github.com/gin-gonic/gin"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

const mcpUploadPath = "/mcp/uploads"
const mcpAccessHashKey = "bubuAccessTokenHash"

type mcpUploadStore interface {
	nodeUploadStore
	DiscardCanvasUpload(context.Context, storage.Asset) error
}

type uploadLimit struct {
	kind storage.Kind
	size int64
}

var mcpUploadLimits = map[string]uploadLimit{
	"image": {storage.Image, storage.MaxImageBytes},
	"video": {storage.Video, storage.MaxVideoBytes},
	"audio": {storage.Audio, storage.MaxAudioBytes},
}

type uploadCanvasAssetInput struct {
	CanvasID string `json:"canvasId"`
	NodeID   string `json:"nodeId,omitempty"`
	FileName string `json:"fileName"`
	Kind     string `json:"kind"`
}

type uploadCanvasAssetOutput struct {
	CanvasID  string            `json:"canvasId"`
	NodeID    string            `json:"nodeId"`
	UploadURL string            `json:"uploadUrl"`
	Method    string            `json:"method"`
	Headers   map[string]string `json:"headers"`
	ExpiresAt time.Time         `json:"expiresAt"`
	MaxBytes  int64             `json:"maxBytes"`
}

type mcpUploadTicket struct {
	target     persistence.CanvasUpload
	userID     string
	accessHash string
	expiresAt  time.Time
}

type mcpUploadTickets struct {
	mu      sync.Mutex
	tickets map[string]mcpUploadTicket
}

func (s *mcpUploadTickets) issue(ticket mcpUploadTicket) (string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := time.Now()
	for hash, existing := range s.tickets {
		if !existing.expiresAt.After(now) {
			delete(s.tickets, hash)
		}
	}
	if len(s.tickets) >= 1024 {
		return "", errors.New("等待上传的文件过多，请稍后再试")
	}
	token := identity.Token()
	if s.tickets == nil {
		s.tickets = make(map[string]mcpUploadTicket)
	}
	s.tickets[identity.TokenHash(token)] = ticket
	return token, nil
}

func (s *mcpUploadTickets) take(token string) (mcpUploadTicket, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	hash := identity.TokenHash(token)
	ticket, ok := s.tickets[hash]
	delete(s.tickets, hash)
	return ticket, ok && ticket.expiresAt.After(time.Now())
}

func registerMCPUploadTool(server *mcp.Server, g *mcpGateway) {
	mcp.AddTool(server, &mcp.Tool{
		Name: "upload_canvas_asset", Title: "上传本地素材到画布",
		Description: "为用户指定的本地图片、视频或音频申请单次上传。按返回的 uploadUrl、method 和 headers 发送原始文件二进制，HTTP 201 才算上传成功并创建参考素材节点。工具参数只传文件名和画布信息，无需发送文件路径或 Base64。请使用仅能读取用户指定文件的客户端能力，上传头中的凭证只用于该请求。结果不明时用 get_canvas 检查 nodeId 后再申请上传。操作前请保存并离开已打开的画布。",
		InputSchema: map[string]any{
			"type": "object", "additionalProperties": false,
			"required": []string{"canvasId", "fileName", "kind"},
			"properties": map[string]any{
				"canvasId": map[string]any{"type": "string", "minLength": 36, "maxLength": 36, "description": "当前授权用户的目标画布 UUID。"},
				"nodeId":   map[string]any{"type": "string", "minLength": 36, "maxLength": 36, "description": "可选的素材节点 UUID。同一文件重试可复用，已有节点不会被覆盖。"},
				"fileName": map[string]any{"type": "string", "minLength": 1, "maxLength": 255, "description": "文件名，例如 reference.png。仅作为节点名称。"},
				"kind":     map[string]any{"type": "string", "enum": []string{"image", "video", "audio"}},
			},
		},
		Annotations: &mcp.ToolAnnotations{DestructiveHint: new(bool)},
	}, g.prepareCanvasUpload)
}

func (g *mcpGateway) prepareCanvasUpload(ctx context.Context, request *mcp.CallToolRequest, input uploadCanvasAssetInput) (*mcp.CallToolResult, uploadCanvasAssetOutput, error) {
	var output uploadCanvasAssetOutput
	userID, err := mcpActor(request, mcpWriteScope)
	if err != nil {
		return nil, output, err
	}
	if _, ok := g.assets.(mcpUploadStore); !ok {
		return nil, output, errors.New("素材存储暂时不可用")
	}
	actor := request.Extra.TokenInfo
	accessHash, _ := actor.Extra[mcpAccessHashKey].(string)
	expiresAt := time.Now().Add(5 * time.Minute)
	if !actor.Expiration.IsZero() && actor.Expiration.Before(expiresAt) {
		expiresAt = actor.Expiration
	}
	if accessHash == "" || !expiresAt.After(time.Now()) {
		return nil, output, errors.New("需要有效的用户授权")
	}
	limit, ok := mcpUploadLimits[input.Kind]
	if !ok {
		return nil, output, errors.New("请指定图片、视频或音频")
	}
	if input.NodeID == "" {
		input.NodeID = identity.ID()
	}
	target := persistence.CanvasUpload{
		Scope: storage.Scope{CanvasID: input.CanvasID, NodeID: input.NodeID},
		Name:  strings.TrimSpace(input.FileName), Kind: input.Kind,
	}
	if err = g.db.CheckCanvasUploadTarget(ctx, userID, target); err != nil {
		return nil, output, canvasUploadFailure(err)
	}
	if !g.limiter.allow("upload:"+userID, 100) {
		return nil, output, errors.New("上传申请过于频繁，请稍后再试")
	}
	token, err := g.uploads.issue(mcpUploadTicket{target, userID, accessHash, expiresAt})
	if err != nil {
		return nil, output, err
	}
	return nil, uploadCanvasAssetOutput{
		CanvasID: target.CanvasID, NodeID: target.NodeID,
		UploadURL: g.config.Origin + mcpUploadPath, Method: http.MethodPost,
		Headers:   map[string]string{"Authorization": "Bearer " + token, "Content-Type": "application/octet-stream"},
		ExpiresAt: expiresAt, MaxBytes: limit.size,
	}, nil
}

func canvasUploadFailure(err error) *storage.Error {
	switch {
	case errors.Is(err, persistence.ErrNotFound):
		return &storage.Error{Status: 404, Code: "CANVAS_NOT_FOUND", Message: "画布不存在或不属于当前用户。"}
	case errors.Is(err, persistence.ErrConflict):
		return &storage.Error{Status: 409, Code: "UPLOAD_NODE_EXISTS", Message: "素材节点 ID 已存在，请查看画布确认上传结果。"}
	case errors.Is(err, persistence.ErrInvalid):
		return &storage.Error{Status: 400, Code: "INVALID_UPLOAD_TARGET", Message: "画布、节点 ID 或文件名无效，或画布已达到节点或大小限制。"}
	default:
		log.Print("MCP upload canvas operation failed")
		return &storage.Error{Status: 503, Code: "CANVAS_UPLOAD_UNAVAILABLE", Message: "暂时无法保存素材节点，请先查看画布再重试。"}
	}
}

func (g *mcpGateway) receiveCanvasUpload(c *gin.Context) {
	contentType, _, _ := mime.ParseMediaType(c.GetHeader("Content-Type"))
	if contentType != "application/octet-stream" {
		authFailure(c, 415, "INVALID_UPLOAD_TYPE", "请发送单个文件的原始二进制。")
		return
	}
	invalidTicket := func() { authFailure(c, 401, "UPLOAD_TICKET_INVALID", "上传凭证已失效，请重新申请。") }
	scheme, token, _ := strings.Cut(c.GetHeader("Authorization"), " ")
	if !strings.EqualFold(scheme, "Bearer") || !identity.ValidToken(token) {
		invalidTicket()
		return
	}
	ticket, ok := g.uploads.take(token)
	if !ok {
		invalidTicket()
		return
	}
	store, ok := g.assets.(mcpUploadStore)
	if !ok {
		authFailure(c, 503, "STORAGE_NOT_CONFIGURED", "素材存储暂时不可用。")
		return
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), 130*time.Second)
	defer cancel()
	active, err := g.store.AccessHashActive(ctx, ticket.accessHash)
	if err != nil {
		storageFailure(c, canvasUploadFailure(err))
		return
	}
	if !active {
		invalidTicket()
		return
	}
	limit := mcpUploadLimits[ticket.target.Kind]
	if c.Request.ContentLength > limit.size {
		authFailure(c, 413, "FILE_TOO_LARGE", "文件超过该素材类型的大小限制。")
		return
	}
	if c.Request.ContentLength == 0 {
		authFailure(c, 400, "EMPTY_UPLOAD", "请选择非空文件。")
		return
	}
	if err = g.db.CheckCanvasUploadTarget(ctx, ticket.userID, ticket.target); err != nil {
		storageFailure(c, canvasUploadFailure(err))
		return
	}
	reader := http.MaxBytesReader(c.Writer, c.Request.Body, limit.size)
	asset, err := store.SaveNodeUpload(ctx, reader, ticket.target.Scope, limit.kind)
	if err != nil {
		storageFailure(c, err)
		return
	}
	discard := func() {
		ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
		defer cancel()
		if err := store.DiscardCanvasUpload(ctx, asset); err != nil {
			log.Print("MCP upload could not discard unattached object")
		}
	}
	// Recheck authorization after a potentially long file transfer.
	active, err = g.store.AccessHashActive(ctx, ticket.accessHash)
	if err != nil || !active {
		discard()
		if err != nil {
			storageFailure(c, canvasUploadFailure(err))
		} else {
			invalidTicket()
		}
		return
	}
	created, err := g.db.SaveOwnedCanvasUpload(ctx, ticket.userID, ticket.target, asset)
	if err != nil {
		// A lost commit response may still leave a valid asset in the canvas.
		if !errors.Is(err, persistence.ErrCanvasUploadCommitUnknown) {
			discard()
		}
		storageFailure(c, canvasUploadFailure(err))
		return
	}
	c.JSON(http.StatusCreated, struct {
		createCanvasNodeOutput
		Asset mcpCanvasAsset `json:"asset"`
	}{
		createCanvasNodeOutput: createCanvasNodeOutput{CanvasNodeCreation: created, CanvasURL: g.config.Origin + "/?canvas=" + created.CanvasID},
		Asset:                  mcpCanvasAsset{Kind: asset.Kind, Source: asset.Source, ContentType: asset.ContentType, Bytes: asset.Bytes, Media: asset.Media, VideoReference: asset.VideoReference},
	})
}
