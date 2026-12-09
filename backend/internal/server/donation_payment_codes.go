package server

import (
	"context"
	"errors"
	"net/http"
	"strconv"
	"strings"

	"frame-space/backend/internal/persistence"
	"github.com/gin-gonic/gin"
)

type donationPaymentOption struct {
	AmountCents *int64 `json:"amountCents"`
	QRURL       string `json:"qrUrl"`
}

type donationChannel struct {
	ID    string                  `json:"id"`
	Label string                  `json:"label"`
	Codes []donationPaymentOption `json:"codes"`
}

func donationChannels(ctx context.Context, db *persistence.Store) ([]donationChannel, error) {
	codes, err := db.DonationPaymentCodes(ctx, false)
	if err != nil {
		return nil, err
	}
	channels := []donationChannel{
		{ID: "wechat", Label: "微信支付", Codes: []donationPaymentOption{}},
		{ID: "alipay", Label: "支付宝", Codes: []donationPaymentOption{}},
	}
	for _, code := range codes {
		for i := range channels {
			channel := &channels[i]
			if channel.ID == code.Channel {
				channel.Codes = append(channel.Codes, donationPaymentOption{
					AmountCents: code.AmountCents,
					QRURL:       "/api/donations/payment-codes/" + code.ID + "/qr",
				})
				break
			}
		}
	}
	return channels, nil
}

func registerDonationPaymentAdmin(api *gin.RouterGroup, db *persistence.Store) {
	api.GET("/donation-payment-codes", func(c *gin.Context) {
		codes, err := db.DonationPaymentCodes(c.Request.Context(), true)
		if err != nil {
			donationFailure(c, err)
			return
		}
		c.JSON(http.StatusOK, gin.H{"codes": codes, "maxImageBytes": persistence.MaxDonationProof})
	})
	api.POST("/donation-payment-codes", func(c *gin.Context) {
		image, err := readDonationImageForm(c, "qr")
		if err != nil {
			donationFailure(c, err)
			return
		}
		var amountCents *int64
		if raw := strings.TrimSpace(c.Request.PostForm.Get("amountCents")); raw != "" {
			cents, err := strconv.ParseInt(raw, 10, 64)
			if err != nil || cents <= 0 {
				authFailure(c, 400, "DONATION_CODE_AMOUNT_INVALID", "请输入大于零的档位金额。")
				return
			}
			amountCents = &cents
		}
		code, err := db.AddDonationPaymentCode(c.Request.Context(), c.GetString("userID"), c.Request.PostForm.Get("channel"), amountCents, image)
		if errors.Is(err, persistence.ErrConflict) {
			authFailure(c, 409, "DONATION_CODE_EXISTS", "这个渠道和金额已配置收款码，请在原配置上更换图片。")
			return
		}
		if err != nil {
			donationFailure(c, err)
			return
		}
		c.JSON(http.StatusCreated, code)
	})
	api.GET("/donation-payment-codes/:id/qr", donationPaymentImageHandler(db, true))
	api.PUT("/donation-payment-codes/:id/qr", func(c *gin.Context) {
		image, err := readDonationImage(c.Request.Body)
		if err != nil {
			donationFailure(c, err)
			return
		}
		code, err := db.ReplaceDonationPaymentImage(c.Request.Context(), c.GetString("userID"), c.Param("id"), image)
		if err != nil {
			donationFailure(c, err)
			return
		}
		c.JSON(http.StatusOK, code)
	})
	api.PATCH("/donation-payment-codes/:id", func(c *gin.Context) {
		var input struct {
			Enabled *bool `json:"enabled"`
		}
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 4096)
		if c.ShouldBindJSON(&input) != nil || input.Enabled == nil {
			donationFailure(c, persistence.ErrInvalid)
			return
		}
		code, err := db.SetDonationPaymentCodeEnabled(c.Request.Context(), c.GetString("userID"), c.Param("id"), *input.Enabled)
		if err != nil {
			donationFailure(c, err)
			return
		}
		c.JSON(http.StatusOK, code)
	})
}

func donationPaymentImageHandler(db *persistence.Store, includeInactive bool) gin.HandlerFunc {
	return func(c *gin.Context) {
		image, err := db.DonationPaymentImage(c.Request.Context(), c.Param("id"), includeInactive)
		if err != nil {
			donationFailure(c, err)
			return
		}
		writeDonationImage(c, image)
	}
}
