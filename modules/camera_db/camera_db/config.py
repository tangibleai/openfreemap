from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file='.env', extra='ignore')

    database_url: str = 'postgresql://camera_db:camera_db@localhost:5432/camera_db'
    cors_origins: str = 'http://localhost:4321'

    overpass_url: str = 'https://overpass-api.de/api/interpreter'
    overpass_bbox: str = '32.4,-120.6,35.8,-114.4'
    overpass_user_agent: str = 'openfreemap-camera-db/0.1'
    overpass_cache_days: int = 30

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(',') if o.strip()]


settings = Settings()
