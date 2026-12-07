FROM python:3.13-slim AS runtime

WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PYTHONPATH=/app

COPY pyproject.toml uv.lock /workspace/

RUN pip install --no-cache-dir uv \
    && cd /workspace \
    && uv sync --frozen --no-dev

COPY artifacts/api-server/backend /app
COPY development-contract.json /app/development-contract.json

EXPOSE 8080

CMD ["uv", "run", "--project", "/workspace", "uvicorn", "app.main:app", "--no-proxy-headers", "--host", "0.0.0.0", "--port", "8080"]

# Opt-in development packaging only. This target does not set APP_ENV or run
# setup. Keep reviewed photographs private and out of the default runtime image.
FROM runtime AS development-seed
COPY seeds/stellergo/source-names.tsv seeds/stellergo/photo-checksums.json /app/stellergo-seed/
COPY seeds/stellergo/photos/*.jpg /app/stellergo-seed/photos/
ENV STELLERGO_SEED_DIR=/app/stellergo-seed

# docker-compose's unchanged default build excludes optional development inputs.
FROM runtime AS production
