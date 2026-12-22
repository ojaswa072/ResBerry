#!/bin/sh
set -eu

export PORT="${PORT:-8080}"
# Strip any trailing slash so proxy_pass $api_upstream preserves /api/... verbatim
export API_UPSTREAM="${API_UPSTREAM:-http://api:8000}"
API_UPSTREAM="${API_UPSTREAM%/}"
export API_UPSTREAM

if [ -z "${NGINX_RESOLVER:-}" ]; then
    NS="$(awk '/^nameserver[[:space:]]+/{print $2; exit}' /etc/resolv.conf 2>/dev/null || true)"
    case "${NS}" in
        "")
            NGINX_RESOLVER="127.0.0.11"
            ;;
        *:*)
            # nginx requires IPv6 resolver addresses wrapped in brackets
            NGINX_RESOLVER="[${NS}]"
            ;;
        *)
            NGINX_RESOLVER="${NS}"
            ;;
    esac
fi
export NGINX_RESOLVER

envsubst '${PORT} ${API_UPSTREAM} ${NGINX_RESOLVER}' \
    < /etc/nginx/nginx.conf.template \
    > /tmp/nginx.conf

exec nginx -c /tmp/nginx.conf -g "daemon off;"
