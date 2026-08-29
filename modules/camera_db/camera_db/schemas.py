from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, Field


# Slots are numbered from 1, not 0: the number is user-facing (it is drawn
# beside the pin on the map and named in the toast), and "memory1" is what a
# person expects their first saved location to be called. Kept in step with
# camera_map/src/memory.js's FIRST_MEMORY_SLOT/LAST_MEMORY_SLOT.
MIN_MEMORY_SLOT = 1
MAX_MEMORY_SLOT = 10

# Tag keys marking a pin as a saved map location ("memory") rather than a
# camera. Memory pins live in the same table as cameras but are only ever
# shown to the browser that created them - see MemoryCreate below.
MEMORY_TAG = 'memory'


def memory_slot_tag(slot: int) -> str:
    return f'{MEMORY_TAG}{slot}'


class PinCreate(BaseModel):
    lon: float = Field(..., ge=-180, le=180)
    lat: float = Field(..., ge=-90, le=90)
    source: Literal['user', 'overpass', 'memory'] = 'user'
    osm_id: int | None = None
    manufacturer: str | None = None
    direction_deg: float | None = Field(default=None, ge=0, lt=360)
    surveillance_type: str | None = None
    surveillance_zone: str | None = None
    camera_type: str | None = None
    tags: dict[str, Any] = Field(default_factory=dict)
    notes: str | None = None


class PinUpdate(BaseModel):
    lon: float | None = Field(default=None, ge=-180, le=180)
    lat: float | None = Field(default=None, ge=-90, le=90)
    manufacturer: str | None = None
    direction_deg: float | None = Field(default=None, ge=0, lt=360)
    surveillance_type: str | None = None
    surveillance_zone: str | None = None
    camera_type: str | None = None
    tags: dict[str, Any] | None = None
    notes: str | None = None


class MemoryCreate(BaseModel):
    """A map location the user asked the browser to remember: a center plus
    the zoom to restore it at.

    `slot` is the 1-10 index the browser assigned it. Slots are deliberately
    NOT unique in the database - many users independently save their own
    "memory1" - because which memories belong to whom is tracked only by the
    id list in that browser's cookie, never server-side.
    """

    lng: float = Field(..., ge=-180, le=180)
    lat: float = Field(..., ge=-90, le=90)
    zoom: float = Field(..., ge=0, le=24)
    slot: int = Field(..., ge=MIN_MEMORY_SLOT, le=MAX_MEMORY_SLOT)
    notes: str | None = None

    def to_pin(self) -> PinCreate:
        return PinCreate(
            lon=self.lng,
            lat=self.lat,
            source='memory',
            tags={
                MEMORY_TAG: 'yes',
                memory_slot_tag(self.slot): 'yes',
                'zoom': f'{self.zoom:.2f}',
            },
            notes=self.notes,
        )


class PinOut(BaseModel):
    id: UUID
    lon: float
    lat: float
    source: str
    osm_id: int | None
    manufacturer: str | None
    direction_deg: float | None
    surveillance_type: str | None
    surveillance_zone: str | None
    camera_type: str | None
    tags: dict[str, Any]
    notes: str | None
    created_at: datetime
    updated_at: datetime


def pin_out_from_record(record) -> PinOut:
    return PinOut(
        id=record['id'],
        lon=record['lon'],
        lat=record['lat'],
        source=record['source'],
        osm_id=record['osm_id'],
        manufacturer=record['manufacturer'],
        direction_deg=record['direction_deg'],
        surveillance_type=record['surveillance_type'],
        surveillance_zone=record['surveillance_zone'],
        camera_type=record['camera_type'],
        tags=record['tags'] or {},
        notes=record['notes'],
        created_at=record['created_at'],
        updated_at=record['updated_at'],
    )


def pin_to_geojson_feature(pin: PinOut) -> dict[str, Any]:
    return {
        'type': 'Feature',
        'geometry': {'type': 'Point', 'coordinates': [pin.lon, pin.lat]},
        'properties': {
            'id': str(pin.id),
            'source': pin.source,
            'osm_id': pin.osm_id,
            'manufacturer': pin.manufacturer,
            'direction_deg': pin.direction_deg,
            'surveillance_type': pin.surveillance_type,
            'surveillance_zone': pin.surveillance_zone,
            'camera_type': pin.camera_type,
            'tags': pin.tags,
            'notes': pin.notes,
            'created_at': pin.created_at.isoformat(),
            'updated_at': pin.updated_at.isoformat(),
        },
    }


def pins_to_feature_collection(pins: list[PinOut]) -> dict[str, Any]:
    return {
        'type': 'FeatureCollection',
        'features': [pin_to_geojson_feature(p) for p in pins],
    }
