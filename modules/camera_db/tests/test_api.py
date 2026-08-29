"""End-to-end tests of the FastAPI routes, running the real ASGI app
against the Docker Postgres+PostGIS from conftest.py."""

import httpx
import pytest
import pytest_asyncio
from camera_db.schemas import MAX_MEMORY_SLOT, MIN_MEMORY_SLOT


pytestmark = pytest.mark.asyncio


@pytest_asyncio.fixture
async def client(postgis_dsn, monkeypatch):
    monkeypatch.setenv('DATABASE_URL', postgis_dsn)

    # Settings and the db module both cache module-level state, so re-import
    # fresh copies pointed at the test DSN instead of the ones any earlier
    # test/import may have already initialized against a different DB.
    import importlib

    import camera_db.config as config_module

    importlib.reload(config_module)

    import camera_db.db as db_module

    importlib.reload(db_module)

    import camera_db.crud as crud_module

    importlib.reload(crud_module)

    import camera_db.routers.pins as pins_module

    importlib.reload(pins_module)

    import camera_db.main as main_module

    importlib.reload(main_module)

    async with (
        main_module.app.router.lifespan_context(main_module.app),
        pool_truncate(db_module),
    ):
        transport = httpx.ASGITransport(app=main_module.app)
        async with httpx.AsyncClient(transport=transport, base_url='http://test') as ac:
            yield ac


class pool_truncate:
    """Truncate `pins` right after the app's pool is opened, so each test
    starts from an empty table."""

    def __init__(self, db_module):
        self.db_module = db_module

    async def __aenter__(self):
        pool = self.db_module.get_pool()
        async with pool.acquire() as conn:
            await conn.execute('TRUNCATE pins')

    async def __aexit__(self, *exc):
        return False


async def test_health(client):
    res = await client.get('/health')
    assert res.status_code == 200
    assert res.json() == {'status': 'ok'}


async def test_create_get_update_delete_pin(client):
    res = await client.post(
        '/pins',
        json={'lon': -118.24, 'lat': 34.05, 'manufacturer': 'Flock Safety', 'direction_deg': 45},
    )
    assert res.status_code == 201
    pin = res.json()
    assert pin['manufacturer'] == 'Flock Safety'
    pin_id = pin['id']

    res = await client.get(f'/pins/{pin_id}')
    assert res.status_code == 200
    assert res.json()['direction_deg'] == 45

    res = await client.patch(f'/pins/{pin_id}', json={'notes': 'behind the stop sign'})
    assert res.status_code == 200
    assert res.json()['notes'] == 'behind the stop sign'

    res = await client.delete(f'/pins/{pin_id}')
    assert res.status_code == 204

    res = await client.get(f'/pins/{pin_id}')
    assert res.status_code == 404


async def test_get_nonexistent_pin_is_404(client):
    import uuid

    res = await client.get(f'/pins/{uuid.uuid4()}')
    assert res.status_code == 404


async def test_list_and_geojson_search(client):
    await client.post('/pins', json={'lon': -118.24, 'lat': 34.05, 'manufacturer': 'Flock Safety'})
    await client.post('/pins', json={'lon': 10.0, 'lat': 10.0, 'manufacturer': 'Genetec'})

    res = await client.get('/pins', params={'bbox': '-119,33,-117,35'})
    assert res.status_code == 200
    assert len(res.json()) == 1

    res = await client.get('/pins/geojson', params={'manufacturer': 'Genetec'})
    assert res.status_code == 200
    body = res.json()
    assert body['type'] == 'FeatureCollection'
    assert len(body['features']) == 1
    assert body['features'][0]['properties']['manufacturer'] == 'Genetec'


async def test_bad_bbox_is_400(client):
    res = await client.get('/pins', params={'bbox': 'not,a,bbox'})
    assert res.status_code == 400


async def test_create_memory_tags_and_source(client):
    res = await client.post(
        '/pins/memory', json={'lng': -117.08684, 'lat': 32.75364, 'zoom': 12.05, 'slot': 3}
    )
    assert res.status_code == 201
    pin = res.json()
    assert pin['source'] == 'memory'
    assert pin['tags']['memory'] == 'yes'
    assert pin['tags']['memory3'] == 'yes'
    assert pin['tags']['zoom'] == '12.05'
    assert pin['lon'] == pytest.approx(-117.08684)
    assert pin['lat'] == pytest.approx(32.75364)


async def test_create_memory_rejects_out_of_range_slot(client):
    # Slots are 1-10. Zero is rejected too: the numbering is user-facing, and
    # a "memory0" tag would be unreachable by the client, which only ever
    # looks for memory1..memory10.
    for slot in (0, MIN_MEMORY_SLOT - 1, MAX_MEMORY_SLOT + 1):
        res = await client.post('/pins/memory', json={'lng': 0, 'lat': 0, 'zoom': 10, 'slot': slot})
        assert res.status_code == 422


async def test_create_memory_accepts_both_ends_of_the_slot_range(client):
    for slot in (MIN_MEMORY_SLOT, MAX_MEMORY_SLOT):
        res = await client.post('/pins/memory', json={'lng': 0, 'lat': 0, 'zoom': 10, 'slot': slot})
        assert res.status_code == 201
        assert res.json()['tags'][f'memory{slot}'] == 'yes'


async def test_by_ids_returns_only_requested_pins(client):
    a = (await client.post('/pins/memory', json={'lng': 1, 'lat': 1, 'zoom': 10, 'slot': 1})).json()
    b = (await client.post('/pins/memory', json={'lng': 2, 'lat': 2, 'zoom': 10, 'slot': 2})).json()
    await client.post('/pins/memory', json={'lng': 3, 'lat': 3, 'zoom': 10, 'slot': 3})

    res = await client.get('/pins/by-ids', params={'ids': f'{a["id"]},{b["id"]}'})
    assert res.status_code == 200
    got = {p['id'] for p in res.json()}
    assert got == {a['id'], b['id']}


async def test_by_ids_skips_unknown_ids(client):
    import uuid

    a = (await client.post('/pins/memory', json={'lng': 1, 'lat': 1, 'zoom': 10, 'slot': 2})).json()
    res = await client.get('/pins/by-ids', params={'ids': f'{a["id"]},{uuid.uuid4()}'})
    assert res.status_code == 200
    assert [p['id'] for p in res.json()] == [a['id']]


async def test_by_ids_rejects_non_uuid(client):
    res = await client.get('/pins/by-ids', params={'ids': 'not-a-uuid'})
    assert res.status_code == 400


async def test_memory_is_editable_and_deletable_like_any_pin(client):
    pin = (
        await client.post('/pins/memory', json={'lng': 1, 'lat': 1, 'zoom': 10, 'slot': 1})
    ).json()

    res = await client.patch(f'/pins/{pin["id"]}', json={'notes': 'home'})
    assert res.status_code == 200
    assert res.json()['notes'] == 'home'

    assert (await client.delete(f'/pins/{pin["id"]}')).status_code == 204
    assert (await client.get(f'/pins/{pin["id"]}')).status_code == 404
