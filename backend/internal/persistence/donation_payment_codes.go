package persistence

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"
)

type DonationPaymentCode struct {
	ID          string    `json:"id"`
	Channel     string    `json:"channel"`
	AmountCents *int64    `json:"amountCents"`
	Enabled     bool      `json:"enabled"`
	UpdatedAt   time.Time `json:"updatedAt"`
}

const donationPaymentCodeColumns = `id::text,channel,amount_cents,enabled,updated_at`

func scanDonationPaymentCode(row pgx.Row) (DonationPaymentCode, error) {
	var code DonationPaymentCode
	err := row.Scan(&code.ID, &code.Channel, &code.AmountCents, &code.Enabled, &code.UpdatedAt)
	return code, mapError(err)
}

func (s *Store) DonationPaymentCodes(ctx context.Context, includeInactive bool) ([]DonationPaymentCode, error) {
	rows, err := s.Pool.Query(ctx, `SELECT `+donationPaymentCodeColumns+` FROM donation_payment_codes
		WHERE enabled OR $1 ORDER BY channel,amount_cents NULLS LAST`, includeInactive)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	codes := make([]DonationPaymentCode, 0)
	for rows.Next() {
		code, err := scanDonationPaymentCode(rows)
		if err != nil {
			return nil, err
		}
		codes = append(codes, code)
	}
	return codes, rows.Err()
}

func (s *Store) AddDonationPaymentCode(ctx context.Context, actorID, channel string, amountCents *int64, image DonationProof) (DonationPaymentCode, error) {
	if !ValidID(actorID) || (channel != "wechat" && channel != "alipay") ||
		(amountCents != nil && !validDonationAmount(*amountCents)) || !image.valid() {
		return DonationPaymentCode{}, ErrInvalid
	}
	return scanDonationPaymentCode(s.Pool.QueryRow(ctx, `INSERT INTO donation_payment_codes(channel,amount_cents,image_type,image_bytes,updated_by)
		VALUES($1,$2,$3,$4,$5) RETURNING `+donationPaymentCodeColumns, channel, amountCents, image.ContentType, image.Image, actorID))
}

func (s *Store) ReplaceDonationPaymentImage(ctx context.Context, actorID, id string, image DonationProof) (DonationPaymentCode, error) {
	if !ValidID(actorID) || !ValidID(id) || !image.valid() {
		return DonationPaymentCode{}, ErrInvalid
	}
	return scanDonationPaymentCode(s.Pool.QueryRow(ctx, `UPDATE donation_payment_codes
		SET image_type=$2,image_bytes=$3,updated_by=$4,updated_at=now()
		WHERE id=$1 RETURNING `+donationPaymentCodeColumns, id, image.ContentType, image.Image, actorID))
}

func (s *Store) SetDonationPaymentCodeEnabled(ctx context.Context, actorID, id string, enabled bool) (DonationPaymentCode, error) {
	if !ValidID(actorID) || !ValidID(id) {
		return DonationPaymentCode{}, ErrInvalid
	}
	return scanDonationPaymentCode(s.Pool.QueryRow(ctx, `UPDATE donation_payment_codes
		SET enabled=$2,updated_by=$3,updated_at=now()
		WHERE id=$1 RETURNING `+donationPaymentCodeColumns, id, enabled, actorID))
}

func (s *Store) DonationPaymentImage(ctx context.Context, id string, includeInactive bool) (DonationProof, error) {
	var image DonationProof
	if !ValidID(id) {
		return image, ErrInvalid
	}
	err := s.Pool.QueryRow(ctx, `SELECT image_type,image_bytes FROM donation_payment_codes
		WHERE id=$1 AND (enabled OR $2)`, id, includeInactive).Scan(&image.ContentType, &image.Image)
	return image, mapError(err)
}
