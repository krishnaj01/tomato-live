-- One row per webhook event id: the basis of idempotent processing.
CREATE TABLE payment_events (
  id text PRIMARY KEY,
  type text NOT NULL,
  order_id uuid,
  amount numeric(12, 2),
  -- Timestamp from the first delivery's signature, to tell replays from retries.
  signed_at bigint NOT NULL,
  payload jsonb NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now()
);
