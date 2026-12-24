#!/bin/sh
# Turns the environment into TrailBase's configuration and starts it. The environment is the
# only source: config.textproto is written anew on every start, so changes made to it in the
# admin interface do not survive a restart. Users, approvals and data are not touched.
set -eu

: "${DEPOT:=/data}" "${APP_DIR:=/app}" "${TRAIL:=/app/trail}" "${ADDRESS:=0.0.0.0:4000}"
: "${PUBLIC_URL:=http://localhost:4000}" "${SIGNUP:=closed}"
: "${SMTP_HOST:=}" "${SMTP_PORT:=587}" "${SMTP_USER:=}" "${SMTP_PASSWORD:=}" "${SMTP_ENCRYPTION:=starttls}"
: "${MAIL_FROM:=}" "${AI_BASE_URL:=}" "${AI_API_KEY:=}" "${AI_MODEL:=}" "${AI_DAILY_LIMIT:=200}"
: "${S3_ENDPOINT:=}" "${S3_BUCKET:=}" "${S3_REGION:=us-east-1}" "${S3_ACCESS_KEY:=}" "${S3_SECRET_KEY:=}"
: "${ALLOW_PRIVATE_HOSTS:=false}"

die() { echo "quell: $1" >&2; exit 1; }

# A value inside double quotes, for textproto and JSON alike.
quoted() {
  case $1 in *"
"*) die "a setting contains a line break" ;; esac
  printf '"%s"' "$(printf '%s' "$1" | sed 's/[\\"]/\\&/g')"
}

case $SIGNUP in open | approval | closed) ;; *) die "SIGNUP must be open, approval or closed" ;; esac
case $AI_DAILY_LIMIT in '' | *[!0-9]*) die "AI_DAILY_LIMIT must be a number" ;; esac
case $SMTP_PORT in '' | *[!0-9]*) die "SMTP_PORT must be a number" ;; esac
case $ALLOW_PRIVATE_HOSTS in true | false) ;; *) die "ALLOW_PRIVATE_HOSTS must be true or false" ;; esac
case $SMTP_ENCRYPTION in
  starttls) encryption=SMTP_ENCRYPTION_STARTTLS ;;
  tls) encryption=SMTP_ENCRYPTION_TLS ;;
  none) encryption=SMTP_ENCRYPTION_NONE ;;
  *) die "SMTP_ENCRYPTION must be starttls, tls or none" ;;
esac
if [ "$SIGNUP" != closed ] && [ -z "$SMTP_HOST" ]; then
  die "SIGNUP=$SIGNUP needs a mail server (SMTP_HOST), because new addresses are confirmed by e-mail"
fi

umask 077
mkdir -p "$DEPOT/migrations/main" "$DEPOT/quell"
cp "$APP_DIR"/migrations/main/*.sql "$DEPOT/migrations/main/"

# ── TrailBase ─────────────────────────────────────────────────────────────────
{
  echo 'email {'
  if [ -n "$SMTP_HOST" ]; then
    echo "  smtp_host: $(quoted "$SMTP_HOST")"
    echo "  smtp_port: $SMTP_PORT"
    echo "  smtp_encryption: $encryption"
    [ -z "$SMTP_USER" ] || echo "  smtp_username: $(quoted "$SMTP_USER")"
    [ -z "$SMTP_PASSWORD" ] || echo "  smtp_password: $(quoted "$SMTP_PASSWORD")"
  fi
  echo '  sender_name: "Quell Feed"'
  [ -z "$MAIL_FROM" ] || echo "  sender_address: $(quoted "$MAIL_FROM")"
  echo '}'
  echo 'server {'
  echo '  application_name: "Quell Feed"'
  echo "  site_url: $(quoted "$PUBLIC_URL")"
  if [ -n "$S3_BUCKET" ]; then
    echo '  s3_storage_config {'
    [ -z "$S3_ENDPOINT" ] || echo "    endpoint: $(quoted "$S3_ENDPOINT")"
    echo "    region: $(quoted "$S3_REGION")"
    echo "    bucket_name: $(quoted "$S3_BUCKET")"
    echo "    access_key: $(quoted "$S3_ACCESS_KEY")"
    echo "    secret_access_key: $(quoted "$S3_SECRET_KEY")"
    echo '  }'
  fi
  echo '}'
  echo 'auth {'
  # Signing in once a year is enough. The short-lived tokens still end after an hour.
  echo '  refresh_token_ttl_sec: 31536000'
  # Only blocks registering. Existing accounts keep signing in.
  [ "$SIGNUP" != closed ] || echo '  disable_password_auth: true'
  echo '}'
  cat <<'PROTO'
jobs {}
record_apis: [
  {
    name: "snapshot"
    table_name: "snapshot"
    acl_authenticated: [CREATE, READ, DELETE]
    create_access_rule: "_REQ_.owner = _USER_.id AND _USER_.id IN (SELECT user FROM access WHERE approved = 1)"
    read_access_rule: "_ROW_.owner = _USER_.id AND _USER_.id IN (SELECT user FROM access WHERE approved = 1)"
    delete_access_rule: "_ROW_.owner = _USER_.id"
  }
]
PROTO
} > "$DEPOT/config.textproto"

# ── Our own module (guest/src/settings.rs) ────────────────────────────────────
cat > "$DEPOT/quell/quell.json" <<JSON
{
  "signup": "$SIGNUP",
  "ai_base_url": $(quoted "$AI_BASE_URL"),
  "ai_api_key": $(quoted "$AI_API_KEY"),
  "ai_model": $(quoted "$AI_MODEL"),
  "ai_daily_limit": $AI_DAILY_LIMIT,
  "allow_private_hosts": $ALLOW_PRIVATE_HOSTS
}
JSON

# ── The bucket, if S3 is on ───────────────────────────────────────────────────
if [ -n "$S3_BUCKET" ] && [ -n "$S3_ENDPOINT" ]; then
  tries=0
  while :; do
    # The credentials come from standard input and never show up in the process list.
    status=$(printf 'user = %s\n' "$(quoted "$S3_ACCESS_KEY:$S3_SECRET_KEY")" |
      curl -s -K - -o /dev/null -w '%{http_code}' -X PUT --aws-sigv4 "aws:amz:$S3_REGION:s3" \
        "${S3_ENDPOINT%/}/$S3_BUCKET" || true)
    case $status in
      2?? | 409) break ;; # created, or already there
      4??) die "the S3 storage turned the bucket down (HTTP $status), check S3_ACCESS_KEY and S3_SECRET_KEY" ;;
    esac
    tries=$((tries + 1))
    [ "$tries" -lt 30 ] || die "the S3 storage at $S3_ENDPOINT does not answer"
    sleep 1
  done
fi

set -- --depot "$DEPOT" run --address "$ADDRESS" --stderr-logging --runtime-root-fs "$DEPOT/quell"
for component in "$APP_DIR"/wasm/*.wasm; do
  set -- "$@" --runtime-extra-components "$component"
done
[ ! -f "$APP_DIR/web/index.html" ] || set -- "$@" --public-dir "$APP_DIR/web" --spa
exec "$TRAIL" "$@"
