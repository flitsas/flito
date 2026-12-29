# Sidecar flito-sitti-session (Épica #15156, ADR-0067).
# Contexto de build: apps/sitti-session (o raíz con -f apps/sitti-session/Dockerfile apps/sitti-session).
# Imagen esperada en GHCR: ghcr.io/flitsas/flito/sitti-session
#
# Incluye Chromium (Playwright) + Xvfb + noVNC/websockify.
# El pod API FLITO NO instala Chromium: solo habla HTTP con este servicio (ClusterIP).

FROM mcr.microsoft.com/playwright:v1.49.1-jammy

USER root
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
    novnc \
    websockify \
    x11vnc \
    xvfb \
    fluxbox \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev && npx playwright install chromium

COPY src ./src
COPY docker/entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh \
    && mkdir -p /data \
    && chown -R pwuser:pwuser /app /data

ENV PORT=8080 \
    DISPLAY=:99 \
    WEBSOCKIFY_PORT=5900 \
    NOVNC_WEBROOT=/usr/share/novnc \
    SITTI_STORAGE_STATE_PATH=/data/sitti_storage_state.json \
    SITTI_SESSION_ALLOWED_PATHS=/data \
    SITTI_SESSION_JOB_TIMEOUT_SEC=900

EXPOSE 8080
USER pwuser
VOLUME ["/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["/entrypoint.sh"]
