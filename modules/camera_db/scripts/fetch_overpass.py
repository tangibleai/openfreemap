#!/usr/bin/env python3
"""Fetch ALPR camera nodes from Overpass for a bounding box (default:
Southern California) and cache them locally as GeoJSON.

This is meant to be run once (or occasionally to refresh), NOT on every
deploy or every app startup:

    python scripts/fetch_overpass.py
    python scripts/fetch_overpass.py --force        # ignore the cache
    python scripts/fetch_overpass.py --bbox 32.4,-120.6,35.8,-114.4

Rate-limit / bandwidth etiquette this script follows, per Overpass API's
usage policy:
  - one query per run, nodes only (no recursive way/relation geometry)
  - a real User-Agent identifying the tool and a contact point
  - an explicit [timeout:...] in the query itself
  - caches to disk and skips re-fetching unless the cache is stale or
    --force is passed
  - retries on 429/504 with exponential backoff, capped attempts
"""

import argparse
import json
import sys
import time
from datetime import UTC, datetime, timedelta
from pathlib import Path

import httpx


sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from camera_db.config import settings


DATA_DIR = Path(__file__).resolve().parent.parent / 'data'
CACHE_FILE = DATA_DIR / 'socal-alpr-cameras.geojson'

MAX_ATTEMPTS = 3
BACKOFF_SECONDS = 30


def build_query(bbox: str) -> str:
    south, west, north, east = (p.strip() for p in bbox.split(','))
    return f"""
    [out:json][timeout:60];
    (
      node["man_made"="surveillance"]["surveillance:type"="ALPR"]({south},{west},{north},{east});
    );
    out body;
    """


def overpass_element_to_feature(element: dict) -> dict | None:
    if element.get('type') != 'node':
        return None
    tags = element.get('tags', {})
    direction = tags.get('direction') or tags.get('camera:direction')
    try:
        # OSM direction tags are sometimes signed (e.g. -70 instead of 290);
        # normalize into [0, 360) to match our schema's contract.
        direction_deg = float(direction) % 360 if direction is not None else None
    except ValueError:
        direction_deg = None
    return {
        'type': 'Feature',
        'geometry': {'type': 'Point', 'coordinates': [element['lon'], element['lat']]},
        'properties': {
            'osm_id': element['id'],
            'manufacturer': tags.get('manufacturer'),
            'direction_deg': direction_deg,
            'surveillance_type': tags.get('surveillance:type'),
            'surveillance_zone': tags.get('surveillance:zone'),
            'camera_type': tags.get('camera:type'),
            'tags': tags,
        },
    }


def cache_is_fresh(max_age_days: int) -> bool:
    if not CACHE_FILE.exists():
        return False
    age = datetime.now(UTC) - datetime.fromtimestamp(CACHE_FILE.stat().st_mtime, tz=UTC)
    return age < timedelta(days=max_age_days)


def fetch(bbox: str) -> dict:
    query = build_query(bbox)
    headers = {'User-Agent': settings.overpass_user_agent}

    last_error = None
    for attempt in range(1, MAX_ATTEMPTS + 1):
        try:
            response = httpx.post(
                settings.overpass_url,
                data={'data': query},
                headers=headers,
                timeout=120,
            )
            if response.status_code in (429, 504):
                raise httpx.HTTPStatusError(
                    f'rate limited ({response.status_code})',
                    request=response.request,
                    response=response,
                )
            response.raise_for_status()
            return response.json()
        except (httpx.HTTPStatusError, httpx.TransportError) as exc:
            last_error = exc
            if attempt < MAX_ATTEMPTS:
                wait = BACKOFF_SECONDS * (2 ** (attempt - 1))
                print(f'attempt {attempt} failed ({exc}); retrying in {wait}s', file=sys.stderr)
                time.sleep(wait)
    raise RuntimeError(f'overpass fetch failed after {MAX_ATTEMPTS} attempts: {last_error}')


def main() -> None:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument('--bbox', default=settings.overpass_bbox, help='south,west,north,east')
    parser.add_argument('--force', action='store_true', help='ignore the on-disk cache')
    parser.add_argument(
        '--cache-days',
        type=int,
        default=settings.overpass_cache_days,
        help='skip re-fetching if the cache is younger than this',
    )
    args = parser.parse_args()

    DATA_DIR.mkdir(parents=True, exist_ok=True)

    if not args.force and cache_is_fresh(args.cache_days):
        print(
            f'{CACHE_FILE} is fresh (< {args.cache_days}d old); skipping fetch. Use --force to override.'
        )
        return

    print(f'querying Overpass for bbox={args.bbox} ...')
    result = fetch(args.bbox)
    elements = result.get('elements', [])
    features = [f for f in (overpass_element_to_feature(e) for e in elements) if f is not None]

    feature_collection = {'type': 'FeatureCollection', 'features': features}
    CACHE_FILE.write_text(json.dumps(feature_collection, indent=2))
    print(f'wrote {len(features)} camera features to {CACHE_FILE}')


if __name__ == '__main__':
    main()
