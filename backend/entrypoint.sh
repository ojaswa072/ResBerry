#!/bin/sh
set -eu

CACHE_DIR="${PDF_CACHE_DIR:-/data/pdf_cache}"
PORT="${PORT:-8000}"

if [ "$(id -u)" = "0" ]; then
    # Railway mounts volumes as root (0:0, 0755); fix ownership at startup and drop to appuser (10002)
    mkdir -p /data "${CACHE_DIR}"
    chown -R 10002:10002 /data "${CACHE_DIR}"
    exec python3 -c '
import os, sys
os.setgroups([])
os.setgid(10002)
os.setuid(10002)
os.execvp(sys.argv[1], sys.argv[1:])
' uvicorn backend.app.main:app --host 0.0.0.0 --port "${PORT}"
fi

mkdir -p "${CACHE_DIR}"
exec uvicorn backend.app.main:app --host 0.0.0.0 --port "${PORT}"
