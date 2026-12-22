-- Accounts created by the eval hook have no password and can only use their token.
ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL;

CREATE TABLE restaurants (
  id uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  lat double precision NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng double precision NOT NULL CHECK (lng BETWEEN -180 AND 180)
);

CREATE TABLE riders (
  id uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  capacity integer NOT NULL CHECK (capacity > 0),
  -- Orders currently assigned and not yet delivered or cancelled.
  active_orders integer NOT NULL DEFAULT 0,
  -- Last line of defence against overloading a rider, whatever the application does.
  CONSTRAINT riders_load_within_capacity CHECK (active_orders BETWEEN 0 AND capacity)
);
