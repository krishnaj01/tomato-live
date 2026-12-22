CREATE TABLE orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES users (id),
  restaurant_id uuid NOT NULL REFERENCES restaurants (id),
  rider_id uuid REFERENCES riders (id),
  status text NOT NULL DEFAULT 'PLACED'
    CHECK (status IN ('PLACED', 'ACCEPTED', 'READY', 'PICKED_UP', 'DELIVERED', 'CANCELLED')),
  payment_status text NOT NULL DEFAULT 'PENDING' CHECK (payment_status IN ('PENDING', 'PAID')),
  items jsonb NOT NULL,
  total numeric(12, 2) NOT NULL CHECK (total > 0),
  delivery_lat double precision NOT NULL CHECK (delivery_lat BETWEEN -90 AND 90),
  delivery_lng double precision NOT NULL CHECK (delivery_lng BETWEEN -180 AND 180),
  cancel_reason text,
  idempotency_key text NOT NULL,
  -- Hash of the request body, to detect a key reused for a different order.
  request_hash text NOT NULL,
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  -- Makes order creation idempotent even when retries arrive at the same moment.
  CONSTRAINT orders_idempotency UNIQUE (customer_id, idempotency_key),
  CONSTRAINT orders_rider_when_moving
    CHECK (status NOT IN ('PICKED_UP', 'DELIVERED') OR rider_id IS NOT NULL)
);

CREATE INDEX orders_restaurant_idx ON orders (restaurant_id, created_at DESC);
CREATE INDEX orders_rider_idx ON orders (rider_id) WHERE rider_id IS NOT NULL;

-- Append-only history of status changes. Tracking and support read from it.
CREATE TABLE order_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id uuid NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
  status text NOT NULL,
  actor_role text NOT NULL,
  actor_id uuid,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX order_events_order_idx ON order_events (order_id, id);
