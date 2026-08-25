#!/usr/bin/env python3
"""Load the cached Overpass GeoJSON (see fetch_overpass.py) into Postgres.

Idempotent: upserts on `osm_id`, and never touches the `notes` column, so
re-running this after adding notes to an OSM-sourced pin through the API
doesn't clobber them.

    python scripts/seed_db.py
    python scripts/seed_db.py --file data/socal-alpr-cameras.geojson
"""

import argparse
import asyncio
import json
import sys
from pathlib import Path

import asyncpg


sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from camera_db.config import settings
from camera_db.crud import upsert_osm_pins
from camera_db.db import init_connection
from camera_db.schemas import PinCreate


DEFAULT_FILE = Path(__file__).resolve().parent.parent / 'data' / 'socal-alpr-cameras.geojson'


async def seed(file_path: Path) -> None:
    data = json.loads(file_path.read_text())
    features = data.get('features', [])
    if not features:
        print(f'no features found in {file_path}')
        return

    conn = await asyncpg.connect(settings.database_url)
    await init_connection(conn)
    try:
        pins = []
        for feature in features:
            props = feature.get('properties', {})
            lon, lat = feature['geometry']['coordinates']
            direction_deg = props.get('direction_deg')
            if direction_deg is not None:
                # Defensive: normalize even if this came from a cache
                # file written before fetch_overpass.py started doing
                # so itself (OSM direction tags are sometimes signed).
                direction_deg = float(direction_deg) % 360
            pins.append(
                PinCreate(
                    lon=lon,
                    lat=lat,
                    source='overpass',
                    osm_id=props.get('osm_id'),
                    manufacturer=props.get('manufacturer'),
                    direction_deg=direction_deg,
                    surveillance_type=props.get('surveillance_type'),
                    surveillance_zone=props.get('surveillance_zone'),
                    camera_type=props.get('camera_type'),
                    tags=props.get('tags', {}),
                )
            )

        # One pipelined executemany rather than ~11k awaited round trips.
        async with conn.transaction():
            count = await upsert_osm_pins(conn, pins)
        print(f'upserted {count} camera pins from {file_path}')
    finally:
        await conn.close()


def main() -> None:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument('--file', type=Path, default=DEFAULT_FILE)
    args = parser.parse_args()

    if not args.file.exists():
        raise SystemExit(f'{args.file} does not exist. Run scripts/fetch_overpass.py first.')

    asyncio.run(seed(args.file))


if __name__ == '__main__':
    main()
