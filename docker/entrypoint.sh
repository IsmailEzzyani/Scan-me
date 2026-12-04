#!/bin/sh
set -eu

MODE="${1:-web}"

case "$MODE" in
  web)
    if [ "${ENABLE_JOBS_SCHEDULER:-false}" = "true" ]; then
      JOBS_TARGET_URL="http://127.0.0.1:${PORT:-3000}" /app/docker/jobs-loop.sh &
    fi
    exec npm run start -- -H "${HOSTNAME:-0.0.0.0}" -p "${PORT:-3000}"
    ;;
  jobs)
    exec /app/docker/jobs-loop.sh
    ;;
  all)
    JOBS_TARGET_URL="http://127.0.0.1:${PORT:-3000}" /app/docker/jobs-loop.sh &
    exec npm run start -- -H "${HOSTNAME:-0.0.0.0}" -p "${PORT:-3000}"
    ;;
  *)
    exec "$@"
    ;;
esac
