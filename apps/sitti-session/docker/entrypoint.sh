#!/usr/bin/env bash
# Arranca Xvfb + x11vnc (VNC y websockify solo en loopback) + websockify y el control HTTP /v1/*.
set -euo pipefail

DISPLAY_NUM="${DISPLAY#:}"
DISPLAY_NUM="${DISPLAY_NUM:-99}"
export DISPLAY=":${DISPLAY_NUM}"
VNC_PORT="${VNC_PORT:-5901}"
WS_PORT="${WEBSOCKIFY_PORT:-5900}"
NOVNC_ROOT="${NOVNC_WEBROOT:-/usr/share/novnc}"

# X virtual (Chromium headed).
if ! pgrep -x Xvfb >/dev/null 2>&1; then
  Xvfb "${DISPLAY}" -screen 0 1280x800x24 -ac +extension GLX +render -noreset &
  sleep 0.5
fi

# Sin gestor de ventanas a propósito: el menú de fluxbox («Run», fbrun) deja ejecutar cualquier
# comando a quien maneje el visor y esquivaría la política del navegador.

# VNC del display → websockify (noVNC).
if command -v x11vnc >/dev/null 2>&1; then
  x11vnc -display "${DISPLAY}" -rfbport "${VNC_PORT}" -localhost -forever -shared -nopw -xkb -quiet >/tmp/x11vnc.log 2>&1 &
fi

if command -v websockify >/dev/null 2>&1; then
  websockify --web="${NOVNC_ROOT}" "127.0.0.1:${WS_PORT}" "127.0.0.1:${VNC_PORT}" >/tmp/websockify.log 2>&1 &
fi

exec node src/server.js
