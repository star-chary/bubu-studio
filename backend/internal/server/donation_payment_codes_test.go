package server

import (
	"bytes"
	"encoding/json"
	"image"
	"image/png"
	"net/http/httptest"
	"testing"

	"frame-space/backend/internal/persistence"
)

func testPaymentCodePNG(t *testing.T, size int) []byte {
	t.Helper()
	var data bytes.Buffer
	if err := png.Encode(&data, image.NewRGBA(image.Rect(0, 0, size, size))); err != nil {
		t.Fatal(err)
	}
	return data.Bytes()
}

func TestDonationPaymentCodesUseChannelAmountAndAdminConfiguration(t *testing.T) {
	db := authDB(t)
	h := NewRouter(nil, nil, db)
	admin := adminSignIn(t, h, db)
	user := signIn(t, h, "payment-code-viewer@example.test", "test password")
	const adminPath = "/api/admin/donation-payment-codes"
	imageData := testPaymentCodePNG(t, 2)
	create := func(actor *authClient, channel, cents string) *httptest.ResponseRecorder {
		return postDonationImageForm(t, h, actor, adminPath, "qr", map[string]string{"channel": channel, "amountCents": cents}, imageData)
	}
	mustCreate := func(channel, cents string) persistence.DonationPaymentCode {
		result := create(admin, channel, cents)
		assertStatus(t, result, 201)
		var code persistence.DonationPaymentCode
		if err := json.Unmarshal(result.Body.Bytes(), &code); err != nil || code.ID == "" {
			t.Fatalf("invalid payment code response: %s", result.Body)
		}
		return code
	}

	assertStatus(t, create(user, "wechat", "100"), 403)
	assertStatus(t, create(admin, "wechat", "0"), 400)
	fixed := mustCreate("wechat", "100")
	wechatFive := mustCreate("wechat", "500")
	alipayFive := mustCreate("alipay", "500")
	customWechat := mustCreate("wechat", "")
	customAlipay := mustCreate("alipay", "")
	assertStatus(t, create(admin, "wechat", "100"), 409)
	assertStatus(t, create(admin, "wechat", ""), 409)
	if customWechat.AmountCents != nil || customAlipay.AmountCents != nil {
		t.Fatal("custom codes must have no fixed amount")
	}

	openDraft := func() (persistence.DonationRequest, []donationChannel) {
		result := authRequest(h, user, "POST", "/api/donations/draft", nil, nil)
		assertStatus(t, result, 200)
		var response struct {
			Request  persistence.DonationRequest
			Channels []donationChannel
		}
		if err := json.Unmarshal(result.Body.Bytes(), &response); err != nil || len(response.Channels) != 2 {
			t.Fatalf("invalid donation channels: %s", result.Body)
		}
		return response.Request, response.Channels
	}
	publicQR := func(code persistence.DonationPaymentCode) string {
		return "/api/donations/payment-codes/" + code.ID + "/qr"
	}
	draft, channels := openDraft()
	if channels[0].ID != "wechat" || channels[1].ID != "alipay" || len(channels[0].Codes) != 3 || len(channels[1].Codes) != 2 {
		t.Fatal("wrong channel or tier count")
	}
	wechat, alipay := channels[0].Codes, channels[1].Codes
	if wechat[0].QRURL != publicQR(fixed) || wechat[1].QRURL != publicQR(wechatFive) || wechat[2].QRURL != publicQR(customWechat) ||
		alipay[0].QRURL != publicQR(alipayFive) || alipay[1].QRURL != publicQR(customAlipay) {
		t.Fatal("wrong QR associated to a tier or custom amount")
	}
	if wechat[0].AmountCents == nil || *wechat[0].AmountCents != 100 || alipay[0].AmountCents == nil || *alipay[0].AmountCents != 500 ||
		wechat[2].AmountCents != nil || alipay[1].AmountCents != nil {
		t.Fatal("wrong amount associated to a QR")
	}
	assertStatus(t, authRequest(h, nil, "GET", publicQR(fixed), nil, nil), 401)
	show := authRequest(h, user, "GET", publicQR(fixed), nil, nil)
	assertStatus(t, show, 200)
	if !bytes.Equal(show.Body.Bytes(), imageData) || show.Header().Get("Cache-Control") != "private, no-store" {
		t.Fatal("unexpected authenticated QR response")
	}

	newImage := testPaymentCodePNG(t, 3)
	replace := httptest.NewRequest("PUT", adminPath+"/"+fixed.ID+"/qr", bytes.NewReader(newImage))
	replace.AddCookie(admin.cookie)
	replace.Header.Set("Origin", "http://127.0.0.1:5173")
	replace.Header.Set("X-CSRF-Token", admin.session.CSRFToken)
	replacement := httptest.NewRecorder()
	h.ServeHTTP(replacement, replace)
	assertStatus(t, replacement, 200)
	newQR := authRequest(h, user, "GET", publicQR(fixed), nil, nil)
	assertStatus(t, newQR, 200)
	if !bytes.Equal(newQR.Body.Bytes(), newImage) {
		t.Fatal("frontend did not receive replacement QR")
	}

	assertStatus(t, authRequest(h, admin, "PATCH", adminPath+"/"+customWechat.ID, map[string]bool{"enabled": false}, nil), 200)
	assertStatus(t, authRequest(h, user, "GET", publicQR(customWechat), nil, nil), 404)
	assertStatus(t, authRequest(h, admin, "GET", adminPath+"/"+customWechat.ID+"/qr", nil, nil), 200)
	restored, filtered := openDraft()
	if len(filtered[0].Codes) != 2 || len(filtered[1].Codes) != 2 || restored.ID != draft.ID || restored.RemarkCode != draft.RemarkCode {
		t.Fatal("configuration change affected an unrelated channel or the existing draft")
	}
}
