package server

import (
	"bytes"
	"errors"
	"image"
	_ "image/jpeg"
	_ "image/png"
	"io"
	"net/http"
	"strconv"
	"strings"

	"frame-space/backend/internal/persistence"
	"github.com/gin-gonic/gin"
)

func registerDonations(router *gin.Engine, db *persistence.Store) {
	api := router.Group("/api/donations")
	api.POST("/draft", func(c *gin.Context) {
		ctx := c.Request.Context()
		channels, err := donationChannels(ctx, db)
		if err != nil {
			donationFailure(c, err)
			return
		}
		request, err := db.OpenDonation(ctx, c.GetString("userID"))
		if err != nil {
			donationFailure(c, err)
			return
		}
		c.JSON(http.StatusOK, gin.H{"request": request, "channels": channels, "maxProofBytes": persistence.MaxDonationProof})
	})
	api.GET("", donationList(func(c *gin.Context, limit, offset int) ([]persistence.DonationRequest, bool, error) {
		return db.ListDonations(c.Request.Context(), c.GetString("userID"), limit, offset)
	}))
	api.GET("/payment-codes/:id/qr", donationPaymentImageHandler(db, false))
	api.POST("/:id/submit", func(c *gin.Context) {
		input, err := readDonationSubmission(c)
		if err != nil {
			donationFailure(c, err)
			return
		}
		request, err := db.SubmitDonation(c.Request.Context(), c.GetString("userID"), c.Param("id"), input)
		if err != nil {
			donationFailure(c, err)
			return
		}
		c.JSON(http.StatusOK, request)
	})
	api.GET("/:id/proof", donationProofHandler(db, false))
}

func registerDonationAdmin(api *gin.RouterGroup, db *persistence.Store) {
	registerDonationPaymentAdmin(api, db)
	api.GET("/donations", donationList(func(c *gin.Context, limit, offset int) ([]persistence.DonationRequest, bool, error) {
		query := strings.TrimSpace(c.Query("q"))
		if len(query) > 1024 {
			return nil, false, persistence.ErrInvalid
		}
		return db.ListAdminDonations(c.Request.Context(), c.Query("status"), query, limit, offset)
	}))
	api.GET("/donations/:id/proof", donationProofHandler(db, true))
	api.POST("/donations/:id/review", func(c *gin.Context) {
		var review persistence.DonationReview
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 4096)
		if err := c.ShouldBindJSON(&review); err != nil {
			donationFailure(c, persistence.ErrInvalid)
			return
		}
		request, err := db.ReviewDonation(c.Request.Context(), c.GetString("userID"), c.Param("id"), review)
		if err != nil {
			donationFailure(c, err)
			return
		}
		c.JSON(http.StatusOK, request)
	})
}

func donationList(load func(*gin.Context, int, int) ([]persistence.DonationRequest, bool, error)) gin.HandlerFunc {
	return func(c *gin.Context) {
		const pageSize = 20
		offset, err := strconv.Atoi(c.DefaultQuery("offset", "0"))
		if err != nil || offset < 0 || offset > 100_000 {
			donationFailure(c, persistence.ErrInvalid)
			return
		}
		items, hasMore, err := load(c, pageSize, offset)
		if err != nil {
			donationFailure(c, err)
			return
		}
		c.JSON(http.StatusOK, gin.H{"requests": items, "hasMore": hasMore})
	}
}

var errDonationImageTooLarge = errors.New("donation image exceeds size limit")
var errDonationImageInvalid = errors.New("invalid donation image")

func readDonationImage(reader io.Reader) (persistence.DonationProof, error) {
	var proof persistence.DonationProof
	data, err := io.ReadAll(io.LimitReader(reader, persistence.MaxDonationProof+1))
	if err != nil {
		return proof, err
	}
	if len(data) > persistence.MaxDonationProof {
		return proof, errDonationImageTooLarge
	}
	format := http.DetectContentType(data)
	if format != "image/png" && format != "image/jpeg" {
		return proof, errDonationImageInvalid
	}
	if _, _, err := image.DecodeConfig(bytes.NewReader(data)); err != nil {
		return proof, errDonationImageInvalid
	}
	return persistence.DonationProof{ContentType: format, Image: data}, nil
}

func readDonationSubmission(c *gin.Context) (persistence.DonationSubmission, error) {
	var submission persistence.DonationSubmission
	proof, err := readDonationImageForm(c, "proof")
	if err != nil {
		return submission, err
	}
	submission.Channel = c.Request.PostForm.Get("channel")
	cents, amountError := strconv.ParseInt(c.Request.PostForm.Get("cents"), 10, 64)
	revision, revisionError := strconv.Atoi(c.Request.PostForm.Get("revision"))
	if amountError != nil || revisionError != nil {
		return submission, persistence.ErrInvalid
	}
	submission.Cents, submission.Revision, submission.Proof = cents, revision, proof
	return submission, nil
}

func readDonationImageForm(c *gin.Context, field string) (persistence.DonationProof, error) {
	var proof persistence.DonationProof
	const maxBody = persistence.MaxDonationProof + (64 << 10)
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, maxBody)
	if err := c.Request.ParseMultipartForm(maxBody); err != nil {
		var tooLarge *http.MaxBytesError
		if errors.As(err, &tooLarge) {
			return proof, errDonationImageTooLarge
		}
		return proof, persistence.ErrInvalid
	}
	defer c.Request.MultipartForm.RemoveAll()
	file, _, err := c.Request.FormFile(field)
	if err != nil {
		return proof, errDonationImageInvalid
	}
	defer file.Close()
	return readDonationImage(file)
}

func donationProofHandler(db *persistence.Store, admin bool) gin.HandlerFunc {
	return func(c *gin.Context) {
		owner := c.GetString("userID")
		if admin {
			owner = ""
		}
		proof, err := db.DonationProof(c.Request.Context(), c.Param("id"), owner)
		if err != nil {
			donationFailure(c, err)
			return
		}
		writeDonationImage(c, proof)
	}
}

func writeDonationImage(c *gin.Context, proof persistence.DonationProof) {
	c.Header("Cache-Control", "private, no-store")
	c.Header("X-Content-Type-Options", "nosniff")
	c.Header("Content-Disposition", "inline")
	c.Data(http.StatusOK, proof.ContentType, proof.Image)
}

func donationFailure(c *gin.Context, err error) {
	switch {
	case errors.Is(err, errDonationImageTooLarge):
		authFailure(c, 413, "DONATION_IMAGE_TOO_LARGE", "图片最大支持 5 MB。")
	case errors.Is(err, errDonationImageInvalid):
		authFailure(c, 400, "DONATION_IMAGE_INVALID", "请上传有效的 PNG 或 JPG 图片。")
	case errors.Is(err, persistence.ErrDonationPaymentUsed):
		authFailure(c, 409, "DONATION_PAYMENT_USED", "该收款流水已发放过积分。请核对交易单号。")
	case errors.Is(err, persistence.ErrConflict):
		authFailure(c, 409, "DONATION_CHANGED", "申请状态已变化，请刷新后查看。")
	case errors.Is(err, persistence.ErrNotFound):
		authFailure(c, 404, "DONATION_NOT_FOUND", "找不到该申请或图片。")
	case errors.Is(err, persistence.ErrInvalid):
		authFailure(c, 400, "DONATION_INVALID", "请检查付款信息或审核内容后重试。")
	case errors.Is(err, persistence.ErrAdminRequired):
		authFailure(c, 403, "ADMIN_REQUIRED", "该账号没有后台管理权限。")
	case errors.Is(err, persistence.ErrUserDisabled):
		authFailure(c, 409, "USER_DISABLED", "该用户已停用，无法发放积分。")
	default:
		authFailure(c, 503, "DONATION_UNAVAILABLE", "打赏服务暂时不可用，请稍后重试。")
	}
}
