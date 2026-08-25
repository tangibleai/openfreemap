from uuid import UUID

import asyncpg

from camera_db.schemas import PinCreate, PinOut, PinUpdate, pin_out_from_record


SELECT_COLUMNS = """
    id, ST_X(geom::geometry) AS lon, ST_Y(geom::geometry) AS lat,
    source, osm_id, manufacturer, direction_deg, surveillance_type,
    surveillance_zone, camera_type, tags, notes, created_at, updated_at
"""


async def create_pin(pool: asyncpg.Pool, pin: PinCreate) -> PinOut:
    async with pool.acquire() as conn:
        record = await conn.fetchrow(
            f"""
            INSERT INTO pins (
                geom, source, osm_id, manufacturer, direction_deg,
                surveillance_type, surveillance_zone, camera_type, tags, notes
            ) VALUES (
                ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography,
                $3, $4, $5, $6, $7, $8, $9, $10, $11
            )
            RETURNING {SELECT_COLUMNS}
            """,
            pin.lon,
            pin.lat,
            pin.source,
            pin.osm_id,
            pin.manufacturer,
            pin.direction_deg,
            pin.surveillance_type,
            pin.surveillance_zone,
            pin.camera_type,
            pin.tags,
            pin.notes,
        )
    return pin_out_from_record(record)


async def get_pin(pool: asyncpg.Pool, pin_id: UUID) -> PinOut | None:
    async with pool.acquire() as conn:
        record = await conn.fetchrow(f'SELECT {SELECT_COLUMNS} FROM pins WHERE id = $1', pin_id)
    return pin_out_from_record(record) if record else None


async def get_pins_by_ids(pool: asyncpg.Pool, pin_ids: list[UUID]) -> list[PinOut]:
    """Fetch a specific set of pins. Used for memory pins, whose ownership
    lives only in the caller's cookie - the server never decides which
    memories a browser gets to see, it just returns the ones asked for."""
    if not pin_ids:
        return []
    async with pool.acquire() as conn:
        records = await conn.fetch(
            f'SELECT {SELECT_COLUMNS} FROM pins WHERE id = ANY($1::uuid[])', pin_ids
        )
    return [pin_out_from_record(r) for r in records]


async def update_pin(pool: asyncpg.Pool, pin_id: UUID, patch: PinUpdate) -> PinOut | None:
    fields = patch.model_dump(exclude_unset=True)
    if not fields:
        return await get_pin(pool, pin_id)

    set_clauses = []
    values: list = []

    def add(value) -> str:
        values.append(value)
        return f'${len(values)}'

    if 'lon' in fields or 'lat' in fields:
        # COALESCE against the row's existing geometry rather than reading
        # the pin first: a partial move (dragging updates both, but the API
        # allows either) stays a single round trip, and RETURNING already
        # distinguishes not-found so the pre-read bought nothing.
        lon = add(fields.pop('lon', None))
        lat = add(fields.pop('lat', None))
        set_clauses.append(
            f'geom = ST_SetSRID(ST_MakePoint('
            f'COALESCE({lon}, ST_X(geom::geometry)), '
            f'COALESCE({lat}, ST_Y(geom::geometry))), 4326)::geography'
        )

    for key, value in fields.items():
        set_clauses.append(f'{key} = {add(value)}')

    async with pool.acquire() as conn:
        record = await conn.fetchrow(
            f"""
            UPDATE pins SET {', '.join(set_clauses)}
            WHERE id = {add(pin_id)}
            RETURNING {SELECT_COLUMNS}
            """,
            *values,
        )
    return pin_out_from_record(record) if record else None


async def delete_pin(pool: asyncpg.Pool, pin_id: UUID) -> bool:
    async with pool.acquire() as conn:
        result = await conn.execute('DELETE FROM pins WHERE id = $1', pin_id)
    return result != 'DELETE 0'


async def search_pins(
    pool: asyncpg.Pool,
    *,
    bbox: tuple[float, float, float, float] | None = None,
    near: tuple[float, float, float] | None = None,
    manufacturer: str | None = None,
    source: str | None = None,
    q: str | None = None,
    limit: int = 500,
    offset: int = 0,
) -> list[PinOut]:
    clauses = []
    values: list = []

    def add(value) -> str:
        """Append a query parameter and return its placeholder.

        Deriving the number from the list length makes it impossible for the
        $N in the SQL to drift out of step with the order of `values`.
        """
        values.append(value)
        return f'${len(values)}'

    if bbox is not None:
        min_lon, min_lat, max_lon, max_lat = bbox
        clauses.append(
            f'geom && ST_MakeEnvelope({add(min_lon)}, {add(min_lat)}, '
            f'{add(max_lon)}, {add(max_lat)}, 4326)::geography'
        )

    if near is not None:
        lat, lon, radius_m = near
        # ST_MakePoint takes (x, y) = (lon, lat) - the opposite order to how
        # `near` is given, which is why lon is added first here.
        clauses.append(
            f'ST_DWithin(geom, ST_SetSRID(ST_MakePoint({add(lon)}, {add(lat)}), '
            f'4326)::geography, {add(radius_m)})'
        )

    if manufacturer is not None:
        clauses.append(f'manufacturer ILIKE {add(manufacturer)}')

    if source is not None:
        clauses.append(f'source = {add(source)}')
    else:
        # Memory pins share this table with cameras but belong to exactly one
        # browser (ownership lives in that browser's cookie - see
        # modules/camera_map/src/memory.js). A viewport query must therefore
        # never return them, or every user would see everyone else's saved
        # locations rendered as cameras. Ask for source='memory' explicitly
        # to get them; the by-ids lookup is how an owner reads their own.
        clauses.append("source <> 'memory'")

    if q is not None:
        clauses.append(f'notes ILIKE {add(f"%{q}%")}')

    where = f'WHERE {" AND ".join(clauses)}' if clauses else ''

    async with pool.acquire() as conn:
        records = await conn.fetch(
            f"""
            SELECT {SELECT_COLUMNS} FROM pins
            {where}
            ORDER BY id
            LIMIT {add(limit)} OFFSET {add(offset)}
            """,
            *values,
        )
    return [pin_out_from_record(r) for r in records]


UPSERT_OSM_PIN_SQL = """
    INSERT INTO pins (
        geom, source, osm_id, manufacturer, direction_deg,
        surveillance_type, surveillance_zone, camera_type, tags
    ) VALUES (
        ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography,
        'overpass', $3, $4, $5, $6, $7, $8, $9
    )
    ON CONFLICT (osm_id) DO UPDATE SET
        geom = EXCLUDED.geom,
        manufacturer = EXCLUDED.manufacturer,
        direction_deg = EXCLUDED.direction_deg,
        surveillance_type = EXCLUDED.surveillance_type,
        surveillance_zone = EXCLUDED.surveillance_zone,
        camera_type = EXCLUDED.camera_type,
        tags = EXCLUDED.tags
"""


def _osm_pin_row(pin: PinCreate) -> tuple:
    return (
        pin.lon,
        pin.lat,
        pin.osm_id,
        pin.manufacturer,
        pin.direction_deg,
        pin.surveillance_type,
        pin.surveillance_zone,
        pin.camera_type,
        pin.tags,
    )


async def upsert_osm_pin(conn: asyncpg.Connection, pin: PinCreate) -> None:
    """Insert a camera sourced from Overpass, or refresh its metadata on a
    re-seed — but never touch `notes`, so user annotations on an
    OSM-sourced pin survive re-running the seed script."""
    await conn.execute(UPSERT_OSM_PIN_SQL, *_osm_pin_row(pin))


async def upsert_osm_pins(conn: asyncpg.Connection, pins: list[PinCreate]) -> int:
    """Bulk form of upsert_osm_pin for the seed script.

    asyncpg pipelines executemany, so a full Southern California seed
    (~11k rows) costs one round trip instead of one per row - the latency
    dominated the actual database work.
    """
    if not pins:
        return 0
    await conn.executemany(UPSERT_OSM_PIN_SQL, [_osm_pin_row(p) for p in pins])
    return len(pins)
