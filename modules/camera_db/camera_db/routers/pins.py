from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import JSONResponse

from camera_db import crud
from camera_db.db import get_pool
from camera_db.schemas import (
    MemoryCreate,
    PinCreate,
    PinOut,
    PinUpdate,
    pins_to_feature_collection,
)


router = APIRouter(prefix='/pins', tags=['pins'])

BBOX_FORMAT = 'min_lon,min_lat,max_lon,max_lat'
NEAR_FORMAT = 'lat,lon,radius_m'


def _parse_floats(value: str | None, count: int, fmt: str) -> tuple[float, ...] | None:
    """Parse a comma-separated list of exactly `count` floats, or 400."""
    if value is None:
        return None
    try:
        parts = tuple(float(p) for p in value.split(','))
    except ValueError as exc:
        raise HTTPException(400, f'must be "{fmt}"') from exc
    if len(parts) != count:
        raise HTTPException(400, f'must be "{fmt}"')
    return parts


class PinFilters:
    """Query params shared by both list endpoints, parsed once.

    `limit` deliberately stays per-endpoint: the GeoJSON variant feeds a
    whole map viewport and so allows a much higher cap than the paged
    JSON one.
    """

    def __init__(
        self,
        bbox: str | None = Query(None, description=BBOX_FORMAT),
        near: str | None = Query(None, description=NEAR_FORMAT),
        manufacturer: str | None = None,
        source: str | None = None,
        q: str | None = Query(None, description='substring search over notes'),
        offset: int = 0,
    ):
        self.bbox = _parse_floats(bbox, 4, BBOX_FORMAT)
        self.near = _parse_floats(near, 3, NEAR_FORMAT)
        self.manufacturer = manufacturer
        self.source = source
        self.q = q
        self.offset = offset


async def _search(filters: PinFilters, limit: int) -> list[PinOut]:
    return await crud.search_pins(
        get_pool(),
        bbox=filters.bbox,
        near=filters.near,
        manufacturer=filters.manufacturer,
        source=filters.source,
        q=filters.q,
        limit=limit,
        offset=filters.offset,
    )


@router.get('', response_model=list[PinOut])
async def list_pins(
    filters: PinFilters = Depends(),
    limit: int = Query(500, le=5000),
):
    return await _search(filters, limit)


@router.get('/geojson')
async def list_pins_geojson(
    filters: PinFilters = Depends(),
    limit: int = Query(5000, le=20000),
):
    """GeoJSON FeatureCollection, ready to feed straight into a MapLibre
    `addSource({type: 'geojson', data: ...})` call."""
    pins = await _search(filters, limit)
    return JSONResponse(content=pins_to_feature_collection(pins))


@router.post('', response_model=PinOut, status_code=201)
async def create_pin(pin: PinCreate):
    return await crud.create_pin(get_pool(), pin)


# --- memories -------------------------------------------------------------
# Declared before the /{pin_id} routes below: those take a UUID path param,
# so a literal path like /pins/memory registered after them would 422 rather
# than fall through.


@router.post('/memory', response_model=PinOut, status_code=201)
async def create_memory(memory: MemoryCreate):
    """Remember a map location (center + zoom) as a `memory` pin.

    The caller is responsible for storing the returned id in its own cookie -
    that id list is the only record of which memories belong to which
    browser, so a memory nobody has the id for is simply unreachable.
    """
    return await crud.create_pin(get_pool(), memory.to_pin())


@router.get('/by-ids', response_model=list[PinOut])
async def get_pins_by_ids(
    ids: str = Query(..., description='comma-separated pin UUIDs'),
    limit: int = Query(100, le=500),
):
    """Look up specific pins by id - how a browser re-loads the memories
    listed in its cookie. Unknown ids are skipped rather than erroring, so a
    cookie referencing a since-deleted memory still works."""
    try:
        pin_ids = [UUID(part) for part in ids.split(',') if part.strip()]
    except ValueError as exc:
        raise HTTPException(400, 'ids must be comma-separated UUIDs') from exc
    return await crud.get_pins_by_ids(get_pool(), pin_ids[:limit])


@router.get('/{pin_id}', response_model=PinOut)
async def get_pin(pin_id: UUID):
    pin = await crud.get_pin(get_pool(), pin_id)
    if pin is None:
        raise HTTPException(404, 'pin not found')
    return pin


@router.patch('/{pin_id}', response_model=PinOut)
async def update_pin(pin_id: UUID, patch: PinUpdate):
    pin = await crud.update_pin(get_pool(), pin_id, patch)
    if pin is None:
        raise HTTPException(404, 'pin not found')
    return pin


@router.delete('/{pin_id}', status_code=204)
async def delete_pin(pin_id: UUID):
    deleted = await crud.delete_pin(get_pool(), pin_id)
    if not deleted:
        raise HTTPException(404, 'pin not found')
