#!/bin/sh
# Runs from the nginx image's entrypoint before the templates are rendered.
# Turns TRUSTED_PROXY_CIDRS (comma- or space-separated) into set_real_ip_from
# lines, so $remote_addr is the real client behind your ingress/load balancer
# and the backend can rate-limit per client. Empty (the default): trust no
# forwarded headers and use the TCP peer address.
set -eu

out=/etc/nginx/conf.d/00-real-ip.conf
: > "$out"
cidrs=$(printf '%s' "${TRUSTED_PROXY_CIDRS:-}" | tr ',' ' ')
for c in $cidrs; do
    case "$c" in
        *[!0-9A-Fa-f.:/]*)
            echo "15-real-ip.sh: invalid entry in TRUSTED_PROXY_CIDRS: $c" >&2
            exit 1
            ;;
    esac
    echo "set_real_ip_from $c;" >> "$out"
done
if [ -s "$out" ]; then
    printf 'real_ip_header X-Forwarded-For;\nreal_ip_recursive on;\n' >> "$out"
fi
