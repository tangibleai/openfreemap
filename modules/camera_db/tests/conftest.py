"""Test fixtures.

Integration tests need a real Postgres+PostGIS (the queries use
ST_MakePoint/ST_DWithin/etc., which no in-memory substitute speaks). The
`postgis_db` fixture spins one up in Docker for the session, applies
db/schema.sql via the image's docker-entrypoint-initdb.d mechanism, and
tears it down afterwards. Tests that need it are skipped automatically if
Docker isn't available, rather than failing the whole suite.
"""

import shutil
import subprocess
import time
from pathlib import Path

import asyncpg
import pytest
import pytest_asyncio


ROOT = Path(__file__).resolve().parent.parent
SCHEMA_SQL = ROOT / 'db' / 'schema.sql'
CONTAINER_NAME = 'camera_db_pytest'
TEST_PORT = 55432
TEST_DSN = f'postgresql://camera_db_test:camera_db_test@localhost:{TEST_PORT}/camera_db_test'


def _docker_available() -> bool:
    if shutil.which('docker') is None:
        return False
    try:
        subprocess.run(['docker', 'info'], capture_output=True, timeout=5, check=True)
        return True
    except Exception:
        return False


@pytest.fixture(scope='session')
def docker_available():
    if not _docker_available():
        pytest.skip('docker is not available; skipping tests that need a real Postgres+PostGIS')
    return True


@pytest_asyncio.fixture(scope='session')
async def postgis_dsn(docker_available):
    subprocess.run(['docker', 'rm', '-f', CONTAINER_NAME], capture_output=True, check=False)
    subprocess.run(
        [
            'docker',
            'run',
            '-d',
            '--name',
            CONTAINER_NAME,
            '-e',
            'POSTGRES_USER=camera_db_test',
            '-e',
            'POSTGRES_PASSWORD=camera_db_test',
            '-e',
            'POSTGRES_DB=camera_db_test',
            '-p',
            f'{TEST_PORT}:5432',
            '-v',
            f'{SCHEMA_SQL}:/docker-entrypoint-initdb.d/01_schema.sql:ro',
            'postgis/postgis:16-3.4',
        ],
        check=True,
        capture_output=True,
    )

    try:
        conn = None
        for _ in range(60):
            try:
                conn = await asyncpg.connect(TEST_DSN)
                break
            except Exception:
                time.sleep(1)
        if conn is None:
            raise RuntimeError('postgis test container never became ready')
        await conn.close()
        yield TEST_DSN
    finally:
        subprocess.run(['docker', 'rm', '-f', CONTAINER_NAME], capture_output=True, check=False)


@pytest_asyncio.fixture
async def pool(postgis_dsn):
    from camera_db.db import init_connection

    pool = await asyncpg.create_pool(postgis_dsn, min_size=1, max_size=5, init=init_connection)
    async with pool.acquire() as conn:
        await conn.execute('TRUNCATE pins')
    yield pool
    await pool.close()
