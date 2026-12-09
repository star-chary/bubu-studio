CREATE TABLE donation_payment_codes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    channel text NOT NULL CHECK (channel IN ('wechat', 'alipay')),
    amount_cents bigint CHECK (amount_cents BETWEEN 1 AND 9007199254740991),
    image_type text NOT NULL CHECK (image_type IN ('image/png', 'image/jpeg')),
    image_bytes bytea NOT NULL CHECK (octet_length(image_bytes) BETWEEN 1 AND 5242880),
    enabled boolean NOT NULL DEFAULT true,
    updated_by uuid NOT NULL REFERENCES users(id),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE NULLS NOT DISTINCT (channel, amount_cents)
);
