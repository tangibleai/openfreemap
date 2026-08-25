import json

import asyncpg

from camera_db.config import settings


_pool: asyncpg.Pool | None = None


async def init_connection(conn: asyncpg.Connection) -> None:
    await conn.set_type_codec(
        'jsonb', encoder=json.dumps, decoder=json.loads, schema='pg_catalog', format='text'
    )


async def open_pool() -> asyncpg.Pool:
    global _pool
    if _pool is None:
        _pool = await asyncpg.create_pool(
            settings.database_url, min_size=1, max_size=10, init=init_connection
        )
    return _pool


async def close_pool() -> None:
    global _pool
    if _pool is not None:
        await _pool.close()
        _pool = None


def get_pool() -> asyncpg.Pool:
    if _pool is None:
        raise RuntimeError('db pool not initialized, call open_pool() first')
    return _pool
