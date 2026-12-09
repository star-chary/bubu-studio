package server

import (
	"bytes"
	"encoding/json"
	"image"
	"image/png"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"

	"frame-space/backend/internal/persistence"
)

func donationResponse(t *testing.T, result *httptest.ResponseRecorder) persistence.DonationRequest {
	t.Helper()
	assertStatus(t, result, 200)
	var request persistence.DonationRequest
	if err := json.Unmarshal(result.Body.Bytes(), &request); err != nil || request.ID == "" {
		t.Fatalf("invalid donation response: %v %s", err, result.Body)
	}
	return request
}

func postDonationProof(t *testing.T, h http.Handler, user *authClient, request persistence.DonationRequest, data []byte) *httptest.ResponseRecorder {
	t.Helper()
	return postDonationImageForm(t, h, user, "/api/donations/"+request.ID+"/submit", "proof",
		map[string]string{"revision": strconv.Itoa(request.Revision), "channel": "wechat", "cents": "1200"}, data)
}

func postDonationImageForm(t *testing.T, h http.Handler, user *authClient, path, field string, fields map[string]string, data []byte) *httptest.ResponseRecorder {
	t.Helper()
	var body bytes.Buffer
	form := multipart.NewWriter(&body)
	for key, value := range fields {
		if err := form.WriteField(key, value); err != nil {
			t.Fatal(err)
		}
	}
	part, err := form.CreateFormFile(field, "test-image.png")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := part.Write(data); err != nil {
		t.Fatal(err)
	}
	if err := form.Close(); err != nil {
		t.Fatal(err)
	}
	req := httptest.NewRequest("POST", path, &body)
	req.AddCookie(user.cookie)
	req.Header.Set("Origin", "http://127.0.0.1:5173")
	req.Header.Set("X-CSRF-Token", user.session.CSRFToken)
	req.Header.Set("Content-Type", form.FormDataContentType())
	result := httptest.NewRecorder()
	h.ServeHTTP(result, req)
	return result
}

func TestDonationProofAccessAndReviewDoesNotDoubleCredit(t *testing.T) {
	db := authDB(t)
	var imageData bytes.Buffer
	if err := png.Encode(&imageData, image.NewRGBA(image.Rect(0, 0, 2, 2))); err != nil {
		t.Fatal(err)
	}
	h := NewRouter(nil, nil, db)
	const draftURL = "/api/donations/draft"
	assertStatus(t, authRequest(h, nil, "POST", draftURL, nil, nil), 401)
	user := signIn(t, h, "donor@example.test", "test password")
	other := signIn(t, h, "someone-else@example.test", "test password")
	admin := adminSignIn(t, h, db)

	openDraft := func() persistence.DonationRequest {
		result := authRequest(h, user, "POST", draftURL, map[string]string{"userId": other.session.User.ID}, nil)
		assertStatus(t, result, 200)
		var body struct{ Request persistence.DonationRequest }
		if err := json.Unmarshal(result.Body.Bytes(), &body); err != nil || body.Request.UserID != user.session.User.ID {
			t.Fatalf("draft not bound to session user: %v %s", err, result.Body)
		}
		return body.Request
	}
	draft := openDraft()
	if len(draft.RemarkCode) != 4 {
		t.Fatalf("wanted four characters in the new donation remark code, got %d", len(draft.RemarkCode))
	}
	if repeated := openDraft(); repeated.ID != draft.ID || repeated.RemarkCode != draft.RemarkCode {
		t.Fatal("opening the same draft allocated another code")
	}
	assertStatus(t, postDonationProof(t, h, user, draft, []byte("not an image")), 400)
	request := donationResponse(t, postDonationProof(t, h, user, draft, imageData.Bytes()))
	if request.Status != persistence.DonationPending || !request.HasProof {
		t.Fatal("submitted donation was not saved with its proof")
	}
	if duplicate := donationResponse(t, postDonationProof(t, h, user, draft, imageData.Bytes())); duplicate.Revision != request.Revision {
		t.Fatal("retry changed the submitted request")
	}

	proofPath := "/api/donations/" + request.ID + "/proof"
	assertStatus(t, authRequest(h, other, "GET", proofPath, nil, nil), 404)
	assertStatus(t, authRequest(h, other, "GET", "/api/admin/donations/"+request.ID+"/proof", nil, nil), 403)
	proof := authRequest(h, admin, "GET", "/api/admin/donations/"+request.ID+"/proof", nil, nil)
	assertStatus(t, proof, 200)
	if proof.Header().Get("Cache-Control") != "private, no-store" || !bytes.Equal(proof.Body.Bytes(), imageData.Bytes()) {
		t.Fatal("unexpected authenticated proof response")
	}
	list := authRequest(h, admin, "GET", "/api/admin/donations?status=pending&q="+request.RemarkCode, nil, nil)
	assertStatus(t, list, 200)
	if !strings.Contains(list.Body.String(), user.session.User.Email) {
		t.Fatal("administrator could not find the associated user by remark code")
	}

	reviewPath := "/api/admin/donations/" + request.ID + "/review"
	supplement := persistence.DonationReview{Revision: request.Revision, Status: persistence.DonationNeedsInfo, Note: "请补充交易单号截图"}
	assertStatus(t, authRequest(h, user, "POST", reviewPath, supplement, nil), 403)
	needsInfo := donationResponse(t, authRequest(h, admin, "POST", reviewPath, supplement, nil))
	updated := donationResponse(t, postDonationProof(t, h, user, needsInfo, imageData.Bytes()))
	review := persistence.DonationReview{Status: persistence.DonationCredited, Revision: request.Revision, VerifiedCents: 1200, PaymentReference: "TEST-RECEIPT-ONE", Points: 35}
	assertStatus(t, authRequest(h, admin, "POST", reviewPath, review, nil), 409)
	review.Revision = updated.Revision
	credited := donationResponse(t, authRequest(h, admin, "POST", reviewPath, review, nil))
	repeated := donationResponse(t, authRequest(h, admin, "POST", reviewPath, review, nil))
	if credited.Status != persistence.DonationCredited || credited.Points != 35 || credited.CreditEntryID == 0 || credited.CreditEntryID != repeated.CreditEntryID {
		t.Fatal("approval did not post exactly one linked entry")
	}
	newDraft := openDraft()
	if newDraft.RemarkCode == draft.RemarkCode {
		t.Fatal("separate donations should have separate remark codes")
	}
	second := donationResponse(t, postDonationProof(t, h, user, newDraft, imageData.Bytes()))
	review.Revision = second.Revision
	duplicatePayment := authRequest(h, admin, "POST", "/api/admin/donations/"+second.ID+"/review", review, nil)
	assertStatus(t, duplicatePayment, 409)
	if !strings.Contains(duplicatePayment.Body.String(), "DONATION_PAYMENT_USED") {
		t.Fatalf("unexpected duplicate transaction error: %s", duplicatePayment.Body)
	}
	var points, grants int64
	if err := db.Pool.QueryRow(t.Context(), `SELECT available,(SELECT count(*) FROM credit_ledger WHERE user_id=$1 AND idempotency_key LIKE 'donation-grant:%')
		FROM credit_accounts WHERE user_id=$1`, user.session.User.ID).Scan(&points, &grants); err != nil || points != 235 || grants != 1 {
		t.Fatalf("duplicate approval changed ledger: points=%d, entries=%d, err=%v", points, grants, err)
	}
}
