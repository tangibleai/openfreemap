from datetime import UTC, datetime
from uuid import uuid4

import pytest
from camera_db.schemas import PinCreate, pin_out_from_record, pins_to_feature_collection
from pydantic import ValidationError


def test_pin_create_rejects_out_of_range_direction():
    with pytest.raises(ValidationError):
        PinCreate(lon=0, lat=0, direction_deg=360)
    with pytest.raises(ValidationError):
        PinCreate(lon=0, lat=0, direction_deg=-1)


def test_pin_create_rejects_bad_lon_lat():
    with pytest.raises(ValidationError):
        PinCreate(lon=200, lat=0)
    with pytest.raises(ValidationError):
        PinCreate(lon=0, lat=95)


def test_pin_create_defaults():
    pin = PinCreate(lon=-118.2, lat=34.0)
    assert pin.source == 'user'
    assert pin.osm_id is None
    assert pin.tags == {}


def _record(**overrides):
    base = {
        'id': uuid4(),
        'lon': -118.2,
        'lat': 34.0,
        'source': 'overpass',
        'osm_id': 1,
        'manufacturer': 'Flock Safety',
        'direction_deg': 90.0,
        'surveillance_type': 'ALPR',
        'surveillance_zone': None,
        'camera_type': None,
        'tags': {'foo': 'bar'},
        'notes': 'a note',
        'created_at': datetime.now(UTC),
        'updated_at': datetime.now(UTC),
    }
    base.update(overrides)
    return base


def test_pin_out_from_record_roundtrips():
    pin = pin_out_from_record(_record())
    assert pin.manufacturer == 'Flock Safety'
    assert pin.tags == {'foo': 'bar'}


def test_pins_to_feature_collection_shape():
    pin = pin_out_from_record(_record())
    fc = pins_to_feature_collection([pin])
    assert fc['type'] == 'FeatureCollection'
    feature = fc['features'][0]
    assert feature['type'] == 'Feature'
    assert feature['geometry'] == {'type': 'Point', 'coordinates': [-118.2, 34.0]}
    assert feature['properties']['manufacturer'] == 'Flock Safety'
    assert feature['properties']['notes'] == 'a note'
