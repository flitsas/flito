# Sidecar flito-sitti-session (Épica #15156, ADR-0067).
# Contexto de build: apps/sitti-session (o raíz con -f apps/sitti-session/Dockerfile apps/sitti-session).
# Imagen esperada en GHCR: ghcr.io/flitsas/flito/sitti-session
#
# Incluye Chromium (Playwright) + Xvfb + noVNC/websockify.
# El pod API FLITO NO instala Chromium: solo habla HTTP con este servicio (ClusterIP).

FROM mcr.microsoft.com/playwright:v1.55.1-jammy

USER root
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
    novnc \
    websockify \
    x11vnc \
    xvfb \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npx playwright install chromium

# Política administrada del Chromium de Playwright (NO la de Chrome de marca, /etc/opt/chrome):
# navegación solo a Microsoft/SharePoint, sin file://, descargas, selector de archivos ni DevTools.
COPY docker/policies/flito-sitti.json /etc/chromium/policies/managed/flito-sitti.json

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
