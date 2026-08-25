from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from camera_db.config import settings
from camera_db.db import close_pool, open_pool
from camera_db.routers.pins import router as pins_router


@asynccontextmanager
async def lifespan(app: FastAPI):
    await open_pool()
    yield
    await close_pool()


app = FastAPI(title='camera-db', lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_methods=['*'],
    allow_headers=['*'],
)

app.include_router(pins_router)


@app.get('/health')
async def health():
    return {'status': 'ok'}
