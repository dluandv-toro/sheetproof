FROM python:3.14-slim

COPY --from=ghcr.io/astral-sh/uv:0.14.0 /uv /uvx /bin/

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    SHEETPROOF_WORKSPACES_DIR=/app/workspaces \
    PORT=8000

WORKDIR /app

COPY pyproject.toml uv.lock .python-version ./
RUN uv sync --locked --no-dev --extra web

COPY src/ ./src/
COPY assets/ ./assets/

RUN useradd -m -u 1000 appuser \
    && mkdir -p /app/workspaces \
    && chown -R appuser:appuser /app

USER appuser

EXPOSE 8000

CMD ["sh", "-c", "exec .venv/bin/uvicorn src.api:app --host 0.0.0.0 --port ${PORT:-8000}"]
