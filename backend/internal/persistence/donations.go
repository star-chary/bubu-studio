package persistence

import (
	"context"
	"crypto/rand"
	"errors"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

const (
	DonationDraft     = "draft"
	DonationPending   = "pending"
	DonationNeedsInfo = "needs_info"
	DonationCredited  = "credited"
	DonationRejected  = "rejected"
	MaxDonationProof  = 5 << 20
)

var ErrDonationPaymentUsed = errors.New("donation payment already credited")

type DonationRequest struct {
	ID               string     `json:"id"`
	UserID           string     `json:"userId"`
	Email            string     `json:"email"`
	RemarkCode       string     `json:"remarkCode"`
	Status           string     `json:"status"`
	Revision         int        `json:"revision"`
	Channel          string     `json:"channel,omitempty"`
	ReportedCents    int64      `json:"reportedCents,omitempty"`
	HasProof         bool       `json:"hasProof"`
	VerifiedCents    int64      `json:"verifiedCents,omitempty"`
	PaymentReference string     `json:"paymentReference,omitempty"`
	Points           int64      `json:"points,omitempty"`
	CreditEntryID    int64      `json:"creditEntryId,omitempty"`
	ReviewNote       string     `json:"reviewNote,omitempty"`
	UpdatedAt        time.Time  `json:"updatedAt"`
	SubmittedAt      *time.Time `json:"submittedAt,omitempty"`
	ReviewedAt       *time.Time `json:"reviewedAt,omitempty"`
}

type DonationProof struct {
	ContentType string
	Image       []byte
}

func (p DonationProof) valid() bool {
	return (p.ContentType == "image/png" || p.ContentType == "image/jpeg") && len(p.Image) > 0 && len(p.Image) <= MaxDonationProof
}

type DonationSubmission struct {
	Revision int
	Channel  string
	Cents    int64
	Proof    DonationProof
}

type DonationReview struct {
	Revision         int    `json:"revision"`
	Status           string `json:"status"`
	VerifiedCents    int64  `json:"verifiedCents"`
	PaymentReference string `json:"paymentReference"`
	Points           int64  `json:"points"`
	Note             string `json:"note"`
}

const donationColumns = `d.id::text,d.user_id::text,(SELECT email FROM users WHERE id=d.user_id),
	d.remark_code,d.status,d.revision,COALESCE(d.channel,''),COALESCE(d.reported_cents,0),d.proof_type IS NOT NULL,
	COALESCE(d.verified_cents,0),COALESCE(d.payment_reference,''),COALESCE(d.points,0),COALESCE(d.credit_entry_id,0),
	d.review_note,d.updated_at,d.submitted_at,d.reviewed_at`

func scanDonation(row pgx.Row) (DonationRequest, error) {
	var d DonationRequest
	err := row.Scan(&d.ID, &d.UserID, &d.Email, &d.RemarkCode, &d.Status, &d.Revision, &d.Channel, &d.ReportedCents,
		&d.HasProof, &d.VerifiedCents, &d.PaymentReference, &d.Points, &d.CreditEntryID, &d.ReviewNote,
		&d.UpdatedAt, &d.SubmittedAt, &d.ReviewedAt)
	return d, mapError(err)
}

func donationRemarkCode() string {
	const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"
	var code [4]byte
	rand.Read(code[:])
	for i, value := range code {
		code[i] = alphabet[value&31]
	}
	return string(code[:])
}

func (s *Store) OpenDonation(ctx context.Context, userID string) (DonationRequest, error) {
	if !ValidID(userID) {
		return DonationRequest{}, ErrInvalid
	}
	for range 4 {
		row := s.Pool.QueryRow(ctx, `INSERT INTO donation_requests AS d(user_id,remark_code) VALUES($1,$2)
			ON CONFLICT(user_id) WHERE status='draft' DO UPDATE SET user_id=EXCLUDED.user_id
			RETURNING `+donationColumns, userID, donationRemarkCode())
		donation, err := scanDonation(row)
		if !errors.Is(err, ErrConflict) {
			return donation, err
		}
	}
	return DonationRequest{}, ErrConflict
}

func (s *Store) ListDonations(ctx context.Context, userID string, limit, offset int) ([]DonationRequest, bool, error) {
	rows, err := s.Pool.Query(ctx, `SELECT `+donationColumns+` FROM donation_requests d
		WHERE d.user_id=$1 ORDER BY d.updated_at DESC,d.id DESC LIMIT $2 OFFSET $3`, userID, limit+1, offset)
	return collectDonations(rows, err, limit)
}

func (s *Store) ListAdminDonations(ctx context.Context, status, search string, limit, offset int) ([]DonationRequest, bool, error) {
	switch status {
	case "", DonationDraft, DonationPending, DonationNeedsInfo, DonationCredited, DonationRejected:
	default:
		return nil, false, ErrInvalid
	}
	rows, err := s.Pool.Query(ctx, `SELECT `+donationColumns+` FROM donation_requests d JOIN users u ON u.id=d.user_id
		WHERE ($1='' OR d.status=$1) AND ($2='' OR d.remark_code=upper($2) OR d.user_id::text=$2 OR strpos(lower(u.email),lower($2))>0)
		ORDER BY d.updated_at DESC,d.id DESC LIMIT $3 OFFSET $4`, status, search, limit+1, offset)
	return collectDonations(rows, err, limit)
}

func collectDonations(rows pgx.Rows, err error, limit int) ([]DonationRequest, bool, error) {
	if err != nil {
		return nil, false, err
	}
	defer rows.Close()
	items := make([]DonationRequest, 0, limit)
	for rows.Next() {
		item, err := scanDonation(rows)
		if err != nil {
			return nil, false, err
		}
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return nil, false, err
	}
	if len(items) > limit {
		return items[:limit], true, nil
	}
	return items, false, nil
}

func (s *Store) SubmitDonation(ctx context.Context, userID, id string, input DonationSubmission) (DonationRequest, error) {
	if !ValidID(id) || !ValidID(userID) || input.Revision < 0 ||
		(input.Channel != "wechat" && input.Channel != "alipay") || !validDonationAmount(input.Cents) ||
		!input.Proof.valid() {
		return DonationRequest{}, ErrInvalid
	}
	donation, err := scanDonation(s.Pool.QueryRow(ctx, `UPDATE donation_requests AS d
		SET channel=$4,reported_cents=$5,proof_type=$6,proof_image=$7,status='pending',
			revision=d.revision+1,submitted_at=now(),updated_at=now(),review_note='',reviewed_at=NULL,reviewed_by=NULL
		WHERE d.id=$1 AND d.user_id=$2 AND d.revision=$3 AND d.status IN ('draft','needs_info')
		RETURNING `+donationColumns, id, userID, input.Revision, input.Channel, input.Cents, input.Proof.ContentType, input.Proof.Image))
	if errors.Is(err, ErrNotFound) {
		return s.donationSubmissionResult(ctx, userID, id, input)
	}
	return donation, err
}

func (s *Store) donationSubmissionResult(ctx context.Context, userID, id string, input DonationSubmission) (DonationRequest, error) {
	donation, err := scanDonation(s.Pool.QueryRow(ctx, `SELECT `+donationColumns+` FROM donation_requests d
		WHERE d.id=$1 AND d.user_id=$2 AND d.submitted_at IS NOT NULL AND d.channel=$3 AND d.reported_cents=$4 AND d.proof_image=$5`,
		id, userID, input.Channel, input.Cents, input.Proof.Image))
	if errors.Is(err, ErrNotFound) {
		return donation, ErrConflict
	}
	return donation, err
}

func (s *Store) DonationProof(ctx context.Context, id, userID string) (DonationProof, error) {
	var proof DonationProof
	if !ValidID(id) {
		return proof, ErrInvalid
	}
	err := s.Pool.QueryRow(ctx, `SELECT proof_type,proof_image FROM donation_requests
		WHERE id=$1 AND ($2='' OR user_id::text=$2) AND proof_type IS NOT NULL`, id, userID).Scan(&proof.ContentType, &proof.Image)
	return proof, mapError(err)
}

func validDonationAmount(cents int64) bool {
	return cents > 0 && cents <= 9007199254740991
}

func (s *Store) ReviewDonation(ctx context.Context, actorID, id string, review DonationReview) (DonationRequest, error) {
	review.Note = strings.TrimSpace(review.Note)
	review.PaymentReference = strings.TrimSpace(review.PaymentReference)
	if !ValidID(actorID) || !ValidID(id) || review.Revision < 0 || utf8.RuneCountInString(review.Note) > MaxGrantReasonLength {
		return DonationRequest{}, ErrInvalid
	}
	switch review.Status {
	case DonationCredited:
		if !validDonationAmount(review.VerifiedCents) || review.Points < 1 || review.Points > MaxAdminGrantPoints ||
			review.PaymentReference == "" || len(review.PaymentReference) > 128 {
			return DonationRequest{}, ErrInvalid
		}
	case DonationNeedsInfo, DonationRejected:
		if review.Note == "" {
			return DonationRequest{}, ErrInvalid
		}
	default:
		return DonationRequest{}, ErrInvalid
	}

	tx, err := s.Pool.Begin(ctx)
	if err != nil {
		return DonationRequest{}, err
	}
	defer tx.Rollback(context.Background())
	email, err := adminActorEmail(ctx, tx, actorID)
	if err != nil {
		return DonationRequest{}, err
	}
	donation, err := scanDonation(tx.QueryRow(ctx, `SELECT `+donationColumns+` FROM donation_requests d WHERE d.id=$1 FOR UPDATE`, id))
	if err != nil {
		return donation, err
	}
	if donation.Status == DonationCredited && review.Status == DonationCredited &&
		donation.PaymentReference == review.PaymentReference && donation.VerifiedCents == review.VerifiedCents &&
		donation.Points == review.Points && donation.ReviewNote == review.Note {
		return donation, nil
	}
	if donation.Status != DonationPending || donation.Revision != review.Revision {
		return donation, ErrConflict
	}
	if review.Status == DonationCredited {
		grant, err := grantAdminCreditsTx(ctx, tx, actorID, email, donation.UserID, review.Points,
			"打赏 "+donation.RemarkCode, "donation-grant:"+donation.ID)
		if err != nil {
			return donation, err
		}
		donation, err = scanDonation(tx.QueryRow(ctx, `UPDATE donation_requests AS d
			SET verified_cents=$2,payment_reference=$3,points=$4,credit_entry_id=$5,
				status='credited',review_note=$6,reviewed_by=$7,reviewed_at=now(),updated_at=now(),revision=d.revision+1
			WHERE d.id=$1 RETURNING `+donationColumns, id, review.VerifiedCents, review.PaymentReference,
			review.Points, grant.Entry.ID, review.Note, actorID))
		if errors.Is(err, ErrConflict) {
			return donation, ErrDonationPaymentUsed
		}
	} else {
		donation, err = scanDonation(tx.QueryRow(ctx, `UPDATE donation_requests AS d
			SET status=$2,review_note=$3,reviewed_by=$4,reviewed_at=now(),updated_at=now(),revision=d.revision+1
			WHERE d.id=$1 RETURNING `+donationColumns, id, review.Status, review.Note, actorID))
	}
	if err != nil {
		return donation, err
	}
	if err := tx.Commit(ctx); err != nil {
		var failure *pgconn.PgError
		if errors.As(err, &failure) && failure.ConstraintName == "donation_verified_payment" {
			return donation, ErrDonationPaymentUsed
		}
		return donation, err
	}
	return donation, nil
}
