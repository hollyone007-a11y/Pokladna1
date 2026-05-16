#!/usr/bin/env bash
# =============================================================================
# healthcheck.sh — Check all services health
# Usage: ./scripts/healthcheck.sh
# =============================================================================
set -euo pipefail

PASS=0
FAIL=0

check() {
    local name="$1"
    local cmd="$2"
    if eval "$cmd" > /dev/null 2>&1; then
        echo "✓  $name"
        ((PASS++))
    else
        echo "✗  $name  FAILED"
        ((FAIL++))
    fi
}

echo "=== Workforce Service Health ==="

check "App (HTTP)"      "curl -sf http://localhost:3000/api/health"
check "Postgres"        "docker compose exec -T postgres pg_isready -U workforce"
check "PgBouncer"       "docker compose exec -T pgbouncer pg_isready -h localhost -p 5432"
check "Redis"           "docker compose exec -T redis redis-cli -a \"\$REDIS_PASSWORD\" ping | grep -q PONG"
check "Nginx"           "curl -sf -o /dev/null -w '%{http_code}' http://localhost/nginx-health | grep -q 200"
check "Bot worker"      "docker compose ps bot | grep -q '(healthy)'"
check "Backup service"  "docker compose ps backup | grep -q '(healthy)'"

echo ""
echo "Results: ${PASS} passed, ${FAIL} failed"
[[ $FAIL -eq 0 ]] && exit 0 || exit 1
