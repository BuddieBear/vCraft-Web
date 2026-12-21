#!/bin/sh
set -eu
cd "$(dirname "$0")/../.."
domain=${1:-}
if [ -n "$domain" ] && ! printf '%s\n' "$domain" | grep -Eq '^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$'; then
    echo "Expected a DNS name without scheme or path" >&2
    exit 1
fi
umask 077
set -C
{
    for key in PG_ADMIN_PASSWORD MIGRATOR_PASSWORD APP_PASSWORD JWT_SECRET; do
        value=$(openssl rand -hex 36)
        printf '%s=%s\n' "$key" "$value"
    done
    printf 'DOMAIN=%s\n' "$domain"
} > .env.vps
