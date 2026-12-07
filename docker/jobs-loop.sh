#!/bin/sh
set -eu

TARGET="${JOBS_TARGET_URL:-http://127.0.0.1:3000}"
SECRET="${JOB_SECRET:-dev-job-secret-change-me}"
TZ_NAME="${RESTAURANT_TIMEZONE:-UTC}"

echo "[jobs] waiting for app at ${TARGET}/api/health..."
until curl -fsS "${TARGET}/api/health" >/dev/null 2>&1; do
  sleep 2
done
echo "[jobs] app is healthy, starting scheduler loop (tz=${TZ_NAME})"

run_job() {
  job_name="$1"
  if res=$(curl -fsS -X POST "${TARGET}/api/jobs/${job_name}" \
    -H "Authorization: Bearer ${SECRET}" 2>&1); then
    echo "[jobs] ${job_name}: ${res}"
  else
    echo "[jobs] ${job_name} failed: ${res}" >&2
  fi
}

tick=0
last_daily_utc=""
last_birthday_local=""

while true; do
  run_job "queue"
  run_job "dispatch-messages"
  run_job "order-escalation"

  if [ $((tick % 60)) -eq 0 ]; then
    run_job "expire-vouchers"
  fi

  utc_date=$(date -u +%Y-%m-%d)
  if [ "$utc_date" != "$last_daily_utc" ]; then
    run_job "activate-scheduled"
    run_job "data-retention-cleanup"
    last_daily_utc="$utc_date"
  fi

  local_stamp=$(node -e "
    const d = new Date();
    const tz = process.argv[1] || 'UTC';
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hour12: false
    }).formatToParts(d).reduce((a, x) => (a[x.type] = x.value, a), {});
    console.log(parts.year + '-' + parts.month + '-' + parts.day + ':' + Number(parts.hour));
  " "$TZ_NAME" 2>/dev/null || echo "${utc_date}:9")

  local_date="${local_stamp%:*}"
  local_hour_num="${local_stamp#*:}"

  if [ "$local_hour_num" -ge 9 ] && [ "$local_date" != "$last_birthday_local" ]; then
    run_job "daily-birthday"
    last_birthday_local="$local_date"
  fi

  tick=$((tick + 1))
  sleep 60
done
