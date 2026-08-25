-- PostGIS-backed store for ALPR camera pins (and freeform user pins).
--
-- One row per point: either seeded from an OpenStreetMap/Overpass ALPR
-- export (source='overpass', osm_id set) or added by hand through the API
-- (source='user', osm_id null). Re-running the Overpass seed is idempotent
-- via the unique osm_id + upsert in scripts/seed_db.py.

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE IF NOT EXISTS pins (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    geom GEOGRAPHY(POINT, 4326) NOT NULL,
    source TEXT NOT NULL DEFAULT 'user',
    osm_id BIGINT UNIQUE,
    manufacturer TEXT,
    direction_deg DOUBLE PRECISION,
    surveillance_type TEXT,
    surveillance_zone TEXT,
    camera_type TEXT,
    tags JSONB NOT NULL DEFAULT '{}'::jsonb,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS pins_geom_gix ON pins USING GIST (geom);
CREATE INDEX IF NOT EXISTS pins_notes_trgm ON pins USING GIN (notes gin_trgm_ops);
CREATE INDEX IF NOT EXISTS pins_manufacturer_idx ON pins (manufacturer);
CREATE INDEX IF NOT EXISTS pins_source_idx ON pins (source);
-- Deliberately NO index on created_at. search_pins() orders by `id` (free
-- from the primary key) rather than created_at precisely to avoid one: with
-- `WHERE geom && envelope ORDER BY created_at LIMIT n`, a btree on
-- created_at gives the planner a tempting second path - walk the table in
-- date order and filter by bbox - which degenerates into a full ordered
-- scan whenever the viewport matches fewer than `n` rows (the normal case).
-- A btree can't serve the spatial predicate, so it can only ever replace
-- the GIST scan, never assist it.

CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS pins_set_updated_at ON pins;
CREATE TRIGGER pins_set_updated_at
    BEFORE UPDATE ON pins
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
