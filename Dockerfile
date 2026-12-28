# ---- frontend build ----
# Runs on the build machine's own platform: the output is the same for every platform,
# and npm ci can hang under arm64 emulation in the release workflow.
FROM --platform=$BUILDPLATFORM node:22-alpine AS frontend
WORKDIR /src
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# ---- runtime ----
FROM python:3.12-slim
# The release workflow passes the version number; local builds say "dev".
ARG VERSION=dev
LABEL org.opencontainers.image.title="yiome" \
      org.opencontainers.image.version=$VERSION \
      org.opencontainers.image.source="https://github.com/asiliskender/yiome" \
      org.opencontainers.image.licenses="MIT"
ENV YIOME_VERSION=$VERSION \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    YIOME_DATA_DIR=/data \
    YIOME_STATIC_DIR=/app/static \
    OBSIDIAN_VAULT_DIR=/vault
WORKDIR /app
COPY backend/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt
COPY backend/app ./app
COPY --from=frontend /src/dist ./static
# Writable for any user, so the image also runs with --user (e.g. to own vault files on Linux).
RUN mkdir -p /data && chmod 1777 /data
VOLUME ["/data"]
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/health')" || exit 1
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
