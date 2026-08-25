"""Integration tests against a real Postgres+PostGIS (see conftest.py's
`pool` fixture) - these exercise the actual geospatial SQL."""

import pytest
from camera_db import crud
from camera_db.schemas import PinCreate, PinUpdate


pytestmark = pytest.mark.asyncio


async def test_create_and_get_pin(pool):
    created = await crud.create_pin(
        pool, PinCreate(lon=-118.24, lat=34.05, manufacturer='Flock Safety', direction_deg=90)
    )
    fetched = await crud.get_pin(pool, created.id)
    assert fetched is not None
    assert fetched.manufacturer == 'Flock Safety'
    assert fetched.direction_deg == 90
    assert fetched.lon == pytest.approx(-118.24)
    assert fetched.lat == pytest.approx(34.05)


async def test_get_missing_pin_returns_none(pool):
    from uuid import uuid4

    assert await crud.get_pin(pool, uuid4()) is None


async def test_update_notes_and_move_pin(pool):
    created = await crud.create_pin(pool, PinCreate(lon=0, lat=0))
    updated = await crud.update_pin(pool, created.id, PinUpdate(notes='saw this on 5th st'))
    assert updated.notes == 'saw this on 5th st'

    moved = await crud.update_pin(pool, created.id, PinUpdate(lon=1.0, lat=2.0))
    assert moved.lon == pytest.approx(1.0)
    assert moved.lat == pytest.approx(2.0)
    assert moved.notes == 'saw this on 5th st'  # untouched by the move


async def test_update_missing_pin_returns_none(pool):
    from uuid import uuid4

    assert await crud.update_pin(pool, uuid4(), PinUpdate(notes='x')) is None


async def test_delete_pin(pool):
    created = await crud.create_pin(pool, PinCreate(lon=0, lat=0))
    assert await crud.delete_pin(pool, created.id) is True
    assert await crud.get_pin(pool, created.id) is None
    assert await crud.delete_pin(pool, created.id) is False


async def test_search_by_bbox(pool):
    inside = await crud.create_pin(pool, PinCreate(lon=-118.0, lat=34.0))
    await crud.create_pin(pool, PinCreate(lon=10.0, lat=10.0))  # outside

    results = await crud.search_pins(pool, bbox=(-119.0, 33.0, -117.0, 35.0))
    ids = {r.id for r in results}
    assert inside.id in ids
    assert len(results) == 1


async def test_search_near_radius(pool):
    close = await crud.create_pin(pool, PinCreate(lon=-118.0, lat=34.0))
    await crud.create_pin(pool, PinCreate(lon=-116.0, lat=36.0))  # far away

    results = await crud.search_pins(pool, near=(34.0, -118.0, 5000))
    ids = {r.id for r in results}
    assert close.id in ids
    assert len(results) == 1


async def test_search_by_manufacturer_and_notes(pool):
    await crud.create_pin(pool, PinCreate(lon=0, lat=0, manufacturer='Flock Safety'))
    await crud.create_pin(pool, PinCreate(lon=0, lat=0, manufacturer='Genetec'))
    await crud.create_pin(pool, PinCreate(lon=0, lat=0, notes='hidden behind a bush'))

    flock_only = await crud.search_pins(pool, manufacturer='Flock Safety')
    assert len(flock_only) == 1
    assert flock_only[0].manufacturer == 'Flock Safety'

    note_hits = await crud.search_pins(pool, q='bush')
    assert len(note_hits) == 1
    assert 'bush' in note_hits[0].notes


async def test_upsert_osm_pin_is_idempotent_and_preserves_notes(pool):
    pin = PinCreate(
        lon=-118.1,
        lat=34.1,
        source='overpass',
        osm_id=999,
        manufacturer='Flock Safety',
        direction_deg=0,
    )
    async with pool.acquire() as conn:
        await crud.upsert_osm_pin(conn, pin)

    results = await crud.search_pins(pool, source='overpass')
    assert len(results) == 1
    await crud.update_pin(pool, results[0].id, PinUpdate(notes='spotted here'))

    # Re-seeding with refreshed metadata must not wipe the note.
    refreshed = PinCreate(
        lon=-118.2,
        lat=34.2,
        source='overpass',
        osm_id=999,
        manufacturer='Flock Safety',
        direction_deg=270,
    )
    async with pool.acquire() as conn:
        await crud.upsert_osm_pin(conn, refreshed)

    results = await crud.search_pins(pool, source='overpass')
    assert len(results) == 1
    assert results[0].direction_deg == 270
    assert results[0].lon == pytest.approx(-118.2)
    assert results[0].notes == 'spotted here'


async def test_search_excludes_memory_pins_by_default(pool):
    """Memories belong to one browser (ownership is cookie-side only), so a
    viewport query must never surface them - otherwise every user sees
    everyone else's saved locations drawn as cameras."""
    camera = await crud.create_pin(
        pool, PinCreate(lon=-117.0, lat=32.7, manufacturer='Flock Safety')
    )
    await crud.create_pin(pool, PinCreate(lon=-117.0, lat=32.7, source='memory'))

    results = await crud.search_pins(pool, bbox=(-118.0, 32.0, -116.0, 33.0))
    assert [r.id for r in results] == [camera.id]

    unfiltered = await crud.search_pins(pool)
    assert [r.id for r in unfiltered] == [camera.id]


async def test_search_can_still_ask_for_memories_explicitly(pool):
    memory = await crud.create_pin(pool, PinCreate(lon=0, lat=0, source='memory'))
    await crud.create_pin(pool, PinCreate(lon=0, lat=0))

    results = await crud.search_pins(pool, source='memory')
    assert [r.id for r in results] == [memory.id]


async def test_bulk_upsert_matches_single_upsert_semantics(pool):
    """The bulk path the seeder uses must behave exactly like the single-row
    one: insert new rows, refresh metadata on conflict, leave notes alone."""
    from camera_db.crud import upsert_osm_pins

    pins = [
        PinCreate(lon=1.0, lat=1.0, source='overpass', osm_id=5001, manufacturer='Flock Safety'),
        PinCreate(lon=2.0, lat=2.0, source='overpass', osm_id=5002, manufacturer='Genetec'),
    ]
    async with pool.acquire() as conn:
        assert await upsert_osm_pins(conn, pins) == 2

    stored = await crud.search_pins(pool, source='overpass')
    assert {p.osm_id for p in stored} == {5001, 5002}

    await crud.update_pin(pool, stored[0].id, PinUpdate(notes='keep me'))

    # Re-seed with changed metadata; notes must survive, metadata must update.
    async with pool.acquire() as conn:
        await upsert_osm_pins(
            conn,
            [
                PinCreate(
                    lon=9.0,
                    lat=9.0,
                    source='overpass',
                    osm_id=stored[0].osm_id,
                    manufacturer='Updated',
                )
            ],
        )
    refreshed = await crud.get_pin(pool, stored[0].id)
    assert refreshed.manufacturer == 'Updated'
    assert refreshed.lon == pytest.approx(9.0)
    assert refreshed.notes == 'keep me'


async def test_bulk_upsert_of_nothing_is_a_noop(pool):
    from camera_db.crud import upsert_osm_pins

    async with pool.acquire() as conn:
        assert await upsert_osm_pins(conn, []) == 0
