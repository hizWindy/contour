# syntax=docker/dockerfile:1
#
# The demo site's backend in a container (PLAN-V39 T4-1): the same packages as uv.lock and the
# same code as live's image (engine/backend/Dockerfile), plus the two folders that image leaves
# out: `tests/` (the fakes and the samples) and `demo/` (the demo's runner, guards and reset).
# It is for `demo.contourhq.online` only. It holds no key and no real data.
#
#   cd engine
#   docker build -f demo.Dockerfile -t contour-demo .
#
# The build context is engine/, not engine/backend/, so live's own build and its .dockerignore
# don't change. Nothing is copied by "everything here": each folder is named below, so a file
# beside them (engine/.env on a laptop) can't come in, whatever ignore file the builder reads.
# demo.Dockerfile.dockerignore names the same things again, for the builders that read it.
#
# What can't be in this image: any .env file (named in neither COPY), the client export
# COMPANIES.xlsx and plan/shots/ (both sit outside engine/, so outside the build).
#
# It starts with the demo's runner, never `engine serve`: the runner checks the settings and the
# database, blocks every outside host, wires the fakes in, and only then serves.
#
# Python, the memory model and the telemetry switches are as in engine/backend/Dockerfile: read
# its notes. Keep the two files' versions the same (tests/demo/test_demo_files.py checks).

ARG PYTHON_IMAGE=python:3.12.16-slim-trixie

# --- Build: the packages, installed exactly as uv.lock says ---------------------------------------
FROM ${PYTHON_IMAGE} AS build

ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PYTHON_DOWNLOADS=never \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    PIP_NO_CACHE_DIR=1 \
    ORT_DISABLE_TELEMETRY=1 \
    HF_HUB_DISABLE_TELEMETRY=1

RUN pip install uv==0.11.32

WORKDIR /app/backend

# The packages first, so a change to the code doesn't install them again.
COPY backend/pyproject.toml backend/uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project

# The memory model, before the code, so a change to the code doesn't download it again.
ARG BAKE_MODEL=1
ARG EMBEDDING_MODEL=BAAI/bge-small-en-v1.5
RUN mkdir -p /opt/fastembed \
    && if [ "$BAKE_MODEL" = "1" ]; then \
         .venv/bin/python -c 'import sys; from fastembed import TextEmbedding; m = TextEmbedding(model_name=sys.argv[1], cache_dir="/opt/fastembed"); print("model ok,", len(next(iter(m.passage_embed(["warm up"])))), "numbers")' "$EMBEDDING_MODEL"; \
       fi

# Then the code, folder by folder. `tests/` and `demo/` are what makes this the demo's image.
COPY backend/alembic.ini ./
COPY backend/core ./core
COPY backend/apps ./apps
COPY backend/tests ./tests
COPY backend/demo ./demo
# Of `tests/`, the demo needs the stand-ins and the samples, never a test. The test files are
# not made-up data (some were written against the client export), so none stays in the image.
# This stage is not shipped, so they are in no layer of it either.
RUN find tests -name 'test_*.py' -delete
RUN uv sync --frozen --no-dev

# --- Run: only what is needed, as a normal user ---------------------------------------------------
FROM ${PYTHON_IMAGE} AS runtime

ARG BAKE_MODEL=1

RUN useradd --system --create-home --uid 10001 --shell /usr/sbin/nologin contour

COPY --from=build --chown=contour:contour /app/backend /app/backend
COPY --from=build --chown=contour:contour /opt/fastembed /opt/fastembed

# No browser here: the demo never signs in to Property Daily or Arealytics, and its block would
# refuse the browser's pages anyway. So this image has no Chromium, and is smaller than live's.
ENV PATH="/app/backend/.venv/bin:${PATH}" \
    PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    EMBEDDING_CACHE_DIR=/opt/fastembed \
    ORT_DISABLE_TELEMETRY=1 \
    HF_HUB_DISABLE_TELEMETRY=1 \
    HF_HUB_OFFLINE=${BAKE_MODEL} \
    DEMO_MODE=true

WORKDIR /app/backend
USER contour
EXPOSE 8000

HEALTHCHECK --interval=15s --timeout=5s --start-period=90s --retries=5 \
    CMD ["python", "-c", "import sys, urllib.request; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/api/v1/health', timeout=4).status == 200 else 1)"]

# The demo's runner: the checks, the migration, the first account, the samples, then the server.
CMD ["python", "-m", "demo.serve"]
