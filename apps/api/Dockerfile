# Dockerfile — @operaciones/api (Express + TypeScript, monorepo npm workspaces).
#
# CONTEXTO DE BUILD: la RAÍZ del repo (no apps/api), porque npm workspaces
# necesita package-lock.json y los package.json de todos los workspaces.
#   docker build -f apps/api/Dockerfile .
#
# La imagen final incluye:
#   - dist/ compilado (tsc -b + tsc-alias; imports ESM con extensión .js)
#   - node_modules solo de producción (argon2 trae prebuilds → no necesita gcc)
#   - src/db/migrations/*.sql — el runner dist/scripts/db-apply.js los resuelve
#     como ../../src/db/migrations relativo a dist/scripts (ver db-apply.ts).
#
# Migraciones (una vez desplegado):
#   docker compose run --rm --no-deps api node dist/scripts/db-apply.js

# ── Etapa 1: build ──────────────────────────────────────────────────────────
FROM node:22-bookworm-slim AS build
WORKDIR /app

# @playwright/test está en devDeps de apps/web; no se necesitan navegadores.
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1

# V8 dimensiona el old-space según la RAM total de la máquina: por debajo de ~15 GB
# el tope queda en ~2 GB. El chequeo de tipos de apps/api necesita ~1.6 GB de heap
# —2108 archivos y 3.4 M líneas de .d.ts, de las que `googleapis` aporta el 95 % por
# el barrel de services/googleDrive.ts— así que en un equipo de 16 GB nominales
# (14.9 GiB reales) el build muere con «heap out of memory» (exit 134), mientras que
# en CI, con más RAM, pasa. Este tope explícito quita esa dependencia del hardware.
# Solo aplica a la etapa de build; el runtime no lo hereda.
ENV NODE_OPTIONS=--max-old-space-size=4096

# Manifests primero → capa de npm ci cacheable mientras no cambien deps.
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/shared-types/package.json packages/shared-types/package.json
RUN npm ci

COPY packages/shared-types packages/shared-types
COPY apps/api apps/api
RUN npm run build -w @operaciones/shared-types && npm run build:api

# ── Etapa 2: runtime ────────────────────────────────────────────────────────
FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production \
    PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
WORKDIR /app

# poppler-utils: el OCR local (flito-ocr-local) invoca pdftotext/pdftoppm como
# binarios externos (fallback cuando no hay ANTHROPIC_API_KEY).
# qpdf (Bug #14569): descifra el comprobante SOAT en PDF protegido con contraseña antes del OCR
# (shared/pdf/pdf-cifrado.ts). Sin él la carga de un PDF cifrado falla cerrado con 503.
RUN apt-get update \
    && apt-get install -y --no-install-recommends poppler-utils qpdf \
    && rm -rf /var/lib/apt/lists/*

# npm ci -w exige que TODOS los manifests del workspace estén presentes para
# validar el lockfile, aunque solo instale las deps de apps/api.
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/shared-types/package.json packages/shared-types/package.json
# Se instala TAMBIÉN packages/shared-types: la API lo importa en runtime
# (ERR_MODULE_NOT_FOUND sin el symlink de node_modules/@operaciones/shared-types).
RUN npm ci --omit=dev -w apps/api -w packages/shared-types && npm cache clean --force

# Épica #14911 (ADR-0061): Chromium para el PDF de los informes a clientes (`flito-informes.render.ts`). Solo
# `chromium-headless-shell` (basta para `page.pdf()`), con la revisión atada a `playwright-core` (fijado exacto en
# apps/api/package.json) y sus librerías + fuentes del sistema (`--with-deps`, Debian 12). La etapa anula aquí el
# `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1` de arriba solo para este RUN. Fuera de /app: el `chown` de abajo no lo cubre,
# así que se deja legible para `node` (los navegadores quedan 755 por defecto).
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
RUN PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD= npx --no-install playwright-core install --with-deps --only-shell chromium \
    && chmod -R a+rX /ms-playwright \
    && rm -rf /var/lib/apt/lists/*

COPY --from=build /app/apps/api/dist apps/api/dist
# dist compilado de shared-types (su package.json apunta main → dist/index.js).
COPY --from=build /app/packages/shared-types/dist packages/shared-types/dist
# SQL plano de migraciones (db-apply.js las lee de src/db/migrations en runtime).
COPY apps/api/src/db/migrations apps/api/src/db/migrations
# Catálogo de ubicaciones de Siigo (HU #11293). Mismo motivo que las migraciones: `tsc` no copia
# archivos que no sean código, y siigo.ciudades.service.js lo lee de src/db/data en runtime.
COPY apps/api/src/db/data apps/api/src/db/data
# Modelo Tesseract (eng.traineddata.gz): flito-ocr-local lo carga de vendor/tesseract.
COPY apps/api/vendor apps/api/vendor

RUN chown -R node:node /app
USER node

# WORKDIR = apps/api para que dist/scripts/db-apply.js resuelva ../../src/db/migrations.
WORKDIR /app/apps/api

# El puerto real lo fija la var PORT (env.ts). Convención por ambiente:
# DEV 4052 | QA 5052 | PDN 6052.
EXPOSE 4052

CMD ["node", "dist/server.js"]
