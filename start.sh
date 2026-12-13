#!/usr/bin/env bash
set -euo pipefail

AXIOM_ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
exec python3 "$AXIOM_ROOT/scripts/start.py" "$@"
