CREATE TABLE donation_requests (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id),
    remark_code text NOT NULL UNIQUE,
    status text NOT NULL DEFAULT 'draft'
        CHECK (status IN ('draft','pending','needs_info','credited','rejected')),
    revision integer NOT NULL DEFAULT 0 CHECK (revision >= 0),
    channel text CHECK (channel IN ('wechat','alipay')),
    reported_cents bigint CHECK (reported_cents > 0),
    proof_type text CHECK (proof_type IN ('image/png','image/jpeg')),
    proof_image bytea,
    verified_cents bigint CHECK (verified_cents > 0),
    payment_reference text,
    points bigint CHECK (points > 0),
    credit_entry_id bigint UNIQUE REFERENCES credit_ledger(id),
    reviewed_by uuid REFERENCES users(id),
    review_note text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    submitted_at timestamptz,
    reviewed_at timestamptz,
    CHECK (proof_image IS NULL OR octet_length(proof_image) BETWEEN 1 AND 5242880),
    CHECK ((proof_type IS NULL) = (proof_image IS NULL)),
    CHECK (status = 'draft' OR (channel IS NOT NULL AND reported_cents IS NOT NULL AND proof_type IS NOT NULL AND submitted_at IS NOT NULL)),
    CHECK ((status = 'credited') = (credit_entry_id IS NOT NULL)),
    CHECK (status <> 'credited' OR (verified_cents IS NOT NULL AND payment_reference IS NOT NULL AND points IS NOT NULL))
);

CREATE UNIQUE INDEX donation_one_draft_per_user ON donation_requests(user_id) WHERE status = 'draft';
CREATE UNIQUE INDEX donation_verified_payment ON donation_requests(channel,payment_reference) WHERE payment_reference IS NOT NULL;
CREATE INDEX donation_user_recent ON donation_requests(user_id,updated_at DESC,id DESC);
CREATE INDEX donation_status_recent ON donation_requests(status,updated_at DESC,id DESC);
