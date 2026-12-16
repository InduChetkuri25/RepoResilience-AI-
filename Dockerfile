FROM node:24-bookworm-slim AS frontend
WORKDIR /src/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN --mount=type=secret,id=package_ca \
    if [ -f /run/secrets/package_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/package_ca; fi; \
    npm ci --no-audit --no-fund
COPY frontend/index.html frontend/vite.config.js ./
COPY frontend/src ./src
COPY frontend/public ./public
RUN npm run build

FROM python:3.12-slim-bookworm
ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    RR_DB=/app/data/workspace.db \
    RR_SECURE_COOKIE=1 \
    PORT=3000

WORKDIR /app
RUN apt-get update \
    && apt-get install -y --no-install-recommends git ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --gid 10001 reporesilience \
    && useradd --uid 10001 --gid 10001 --no-create-home reporesilience \
    && install -d -o reporesilience -g reporesilience -m 0700 /app/data
COPY requirements.txt ./
RUN --mount=type=secret,id=package_ca \
    if [ -f /run/secrets/package_ca ]; then export PIP_CERT=/run/secrets/package_ca; fi; \
    python -m pip install --no-cache-dir -r requirements.txt
COPY --chmod=644 backend/*.py ./backend/
RUN chmod 0755 /app/backend
COPY --from=frontend /src/frontend/dist ./frontend/dist

USER 10001:10001
VOLUME ["/app/data"]
EXPOSE 3000
CMD ["sh", "-c", "exec python -m uvicorn backend.main:app --host 0.0.0.0 --port \"$PORT\""]
