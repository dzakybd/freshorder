FROM python:3.12-slim

COPY --from=ghcr.io/astral-sh/uv:0.13.7 /uv /uvx /bin/

ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PYTHON_DOWNLOADS=never \
    PATH="/app/.venv/bin:$PATH" \
    PYTHONUNBUFFERED=1

WORKDIR /app

# Dependencies first: this layer is cached until pyproject.toml / uv.lock change.
COPY pyproject.toml uv.lock README.md ./
RUN --mount=type=cache,target=/root/.cache/uv \
    uv sync --frozen --no-dev --extra pipeline --extra app --no-install-project

# Loader package, SQL schema, API (webapp/viewer and webapp/data are excluded by .dockerignore). data/ and results/ are mounted at run time (see docker-compose.yml).
COPY pipeline ./pipeline
COPY webapp ./webapp
RUN --mount=type=cache,target=/root/.cache/uv \
    uv sync --frozen --no-dev --extra pipeline --extra app

# Default: the loader CLI. The API runs from the same image:
#   docker run --env-file .env -p 8320:8320 freshorder uvicorn api.main:app --app-dir webapp --host 0.0.0.0 --port 8320
ENTRYPOINT []
CMD ["freshops", "--help"]
