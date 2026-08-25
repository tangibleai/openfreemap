FROM python:3.12-slim

WORKDIR /app

COPY pyproject.toml ./
COPY camera_db ./camera_db

RUN pip install --no-cache-dir .

CMD ["uvicorn", "camera_db.main:app", "--host", "0.0.0.0", "--port", "8000"]
