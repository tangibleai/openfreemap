# camera_db

Postgres+PostGIS store and FastAPI search endpoint for ALPR camera pins
(location, FOV direction, manufacturer, and other tags pulled from
OpenStreetMap/Overpass) plus freeform user notes attached to any pin.

Prepopulated once from an Overpass query for Southern California; the
seed is idempotent and safe to re-run without clobbering user-added notes.

## Setup

```bash
cp .env.sample .env    # fill in a real POSTGRES_PASSWORD, contact email, etc.
docker compose up -d db
```

Or install locally and point at any Postgres+PostGIS instance:

```bash
uv venv --python=3.12
source .venv/bin/activate
uv pip install -e .
psql "$DATABASE_URL" -f db/schema.sql
```

## Seed with Southern California camera data

```bash
python scripts/fetch_overpass.py   # one Overpass query, cached to data/socal-alpr-cameras.geojson
python scripts/seed_db.py          # upserts the cached geojson into pins
```

`fetch_overpass.py` only re-queries Overpass if the cache file is missing
or older than `OVERPASS_CACHE_DAYS` (default 30) — pass `--force` to
override. It sends a single bounding-box query (nodes only, no recursive
geometry), a real `User-Agent`, and retries with backoff on 429/504, per
Overpass's usage policy. Re-run it occasionally to pick up new
crowdsourced OSM edits; there's no need to run it more than that.

`seed_db.py` upserts on `osm_id` and never touches the `notes` column, so
re-seeding after annotating a camera through the API is safe.

## Run the API

```bash
uvicorn camera_db.main:app --reload
# or: docker compose up -d
```

### Endpoints

- `GET /pins?bbox=min_lon,min_lat,max_lon,max_lat` — list pins in a box
- `GET /pins?near=lat,lon,radius_m` — list pins within a radius
- `GET /pins?manufacturer=Flock&q=driveway` — filter by manufacturer / substring-search notes
- `GET /pins/geojson?...` — same filters, returned as a GeoJSON
  `FeatureCollection` ready to feed straight into a MapLibre
  `map.addSource({type: 'geojson', data: ...})` call
- `POST /pins` — add a pin (user-added or manually entered camera)
- `GET /pins/{id}` / `PATCH /pins/{id}` / `DELETE /pins/{id}` — read, edit
  (e.g. attach `notes`), or remove a single pin
- `GET /health`

## Using it from a MapLibre page

The [`camera_map`](../camera_map) module is the ready-made frontend
(direction-rotated camera pins + notes editing). To build your own, point a
`geojson` source at `/pins/geojson` instead of a static file, e.g. adapting
`website/src/examples/cluster.html`:

```js
map.addSource('cameras', {
    type: 'geojson',
    data: 'http://localhost:8000/pins/geojson?bbox=-120.6,32.4,-114.4,35.8',
    cluster: true,
    clusterRadius: 50
});
```

## Tests

```bash
uv pip install -e ".[dev]"
uv run pytest
```

`tests/test_pure.py` and `tests/test_schemas.py` need nothing but Python.
`tests/test_crud.py` and `tests/test_api.py` are integration tests that spin
up a real `postgis/postgis` Docker container for the session (see
`tests/conftest.py`) and run the actual PostGIS queries / full FastAPI
routes against it; they're skipped automatically if Docker isn't available.

## Deployment

`ansible/camera_map.yml` (in the repo root's `ansible/` directory) deploys
this alongside [`camera_map`](../camera_map) to a single host via Docker
Compose + nginx + certbot. See that file's header comment for usage.
