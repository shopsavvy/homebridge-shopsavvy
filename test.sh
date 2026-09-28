#!/bin/bash
set -euo pipefail

cd "$(dirname "$0")"

echo "=== homebridge-shopsavvy tests ==="

echo "==> bun install"
bun install

echo "==> typecheck"
bun run typecheck

# Tests run under Node's built-in runner, not bun test: Homebridge's HAP stack
# needs the chacha20-poly1305 cipher, which Bun does not implement.
echo "==> build + node --test (plugin loaded by Homebridge's own loader)"
npm test

echo "All tests passed!"
