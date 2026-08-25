"""Unit tests for the pure (no DB, no network) parts of the Overpass fetch
script - these run everywhere, no Docker or Overpass access needed."""

import sys
import time
from pathlib import Path


sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'scripts'))

import fetch_overpass  # noqa: E402


def test_build_query_interpolates_bbox():
    query = fetch_overpass.build_query('32.4,-120.6,35.8,-114.4')
    assert 'man_made"="surveillance"' in query
    assert 'surveillance:type"="ALPR"' in query
    assert '(32.4,-120.6,35.8,-114.4)' in query
    assert '[timeout:60]' in query


def test_overpass_element_to_feature_skips_non_nodes():
    assert fetch_overpass.overpass_element_to_feature({'type': 'way', 'id': 1}) is None


def test_overpass_element_to_feature_maps_tags():
    element = {
        'type': 'node',
        'id': 12345,
        'lat': 34.05,
        'lon': -118.24,
        'tags': {
            'man_made': 'surveillance',
            'surveillance:type': 'ALPR',
            'surveillance:zone': 'traffic',
            'manufacturer': 'Flock Safety',
            'direction': '180',
        },
    }
    feature = fetch_overpass.overpass_element_to_feature(element)
    assert feature['type'] == 'Feature'
    assert feature['geometry'] == {'type': 'Point', 'coordinates': [-118.24, 34.05]}
    props = feature['properties']
    assert props['osm_id'] == 12345
    assert props['manufacturer'] == 'Flock Safety'
    assert props['direction_deg'] == 180.0
    assert props['surveillance_zone'] == 'traffic'
    assert props['tags']['man_made'] == 'surveillance'


def test_overpass_element_to_feature_tolerates_bad_direction():
    element = {
        'type': 'node',
        'id': 1,
        'lat': 0,
        'lon': 0,
        'tags': {'direction': 'not-a-number'},
    }
    feature = fetch_overpass.overpass_element_to_feature(element)
    assert feature['properties']['direction_deg'] is None


def test_cache_is_fresh_false_when_missing(tmp_path, monkeypatch):
    monkeypatch.setattr(fetch_overpass, 'CACHE_FILE', tmp_path / 'nope.geojson')
    assert fetch_overpass.cache_is_fresh(30) is False


def test_cache_is_fresh_true_for_recent_file(tmp_path, monkeypatch):
    cache = tmp_path / 'cache.geojson'
    cache.write_text('{}')
    monkeypatch.setattr(fetch_overpass, 'CACHE_FILE', cache)
    assert fetch_overpass.cache_is_fresh(30) is True


def test_cache_is_fresh_false_for_stale_file(tmp_path, monkeypatch):
    cache = tmp_path / 'cache.geojson'
    cache.write_text('{}')
    old = time.time() - 40 * 86400
    import os

    os.utime(cache, (old, old))
    monkeypatch.setattr(fetch_overpass, 'CACHE_FILE', cache)
    assert fetch_overpass.cache_is_fresh(30) is False
