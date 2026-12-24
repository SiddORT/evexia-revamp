FROM python:3.13-slim AS runtime

WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PYTHONPATH=/app

# Best Practices video thumbnails.
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg \
    && rm -rf /var/lib/apt/lists/*

COPY pyproject.toml uv.lock /workspace/

RUN pip install --no-cache-dir uv \
    && cd /workspace \
    && uv sync --frozen --no-dev

COPY artifacts/api-server/backend /app
COPY development-contract.json /app/development-contract.json
# Reviewed private seed package for explicit Super Admin first-time setup only.
# Never executed automatically at startup or during migrations.
COPY seeds/stellergo/source-names.tsv seeds/stellergo/photo-checksums.json /app/stellergo-seed/
COPY seeds/stellergo/photos/*.jpg /app/stellergo-seed/photos/
ENV STELLERGO_SEED_DIR=/app/stellergo-seed

EXPOSE 8080

CMD ["uv", "run", "--project", "/workspace", "uvicorn", "app.main:app", "--no-proxy-headers", "--host", "0.0.0.0", "--port", "8080"]

FROM runtime AS production
