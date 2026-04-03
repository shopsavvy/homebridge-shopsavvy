#!/bin/bash
set -e

echo "=== homebridge-shopsavvy structural tests ==="

PASS=0
FAIL=0

assert_file() {
  if [ -f "$1" ]; then
    echo "  PASS: $1 exists"
    PASS=$((PASS + 1))
  else
    echo "  FAIL: $1 missing"
    FAIL=$((FAIL + 1))
  fi
}

assert_contains() {
  if grep -q "$2" "$1" 2>/dev/null; then
    echo "  PASS: $1 contains '$2'"
    PASS=$((PASS + 1))
  else
    echo "  FAIL: $1 does not contain '$2'"
    FAIL=$((FAIL + 1))
  fi
}

assert_not_contains() {
  if grep -qi "$2" "$1" 2>/dev/null; then
    echo "  FAIL: $1 should not contain '$2'"
    FAIL=$((FAIL + 1))
  else
    echo "  PASS: $1 does not contain '$2'"
    PASS=$((PASS + 1))
  fi
}

echo ""
echo "--- Required files ---"
assert_file "package.json"
assert_file "tsconfig.json"
assert_file "src/index.ts"
assert_file "src/platform.ts"
assert_file "src/accessory.ts"
assert_file "config.schema.json"
assert_file "README.md"
assert_file "LICENSE"
assert_file ".gitignore"

echo ""
echo "--- package.json ---"
assert_contains "package.json" '"@shopsavvy/sdk"'
assert_contains "package.json" '"homebridge"'
assert_contains "package.json" '"homebridge-plugin"'
assert_contains "package.json" '"build"'

echo ""
echo "--- src/index.ts ---"
assert_contains "src/index.ts" 'registerPlatform'
assert_contains "src/index.ts" 'ShopSavvyPlatform'

echo ""
echo "--- src/platform.ts ---"
assert_contains "src/platform.ts" 'DynamicPlatformPlugin'
assert_contains "src/platform.ts" 'ShopSavvyDataAPI'
assert_contains "src/platform.ts" 'discoverDevices'
assert_contains "src/platform.ts" 'configureAccessory'
assert_contains "src/platform.ts" 'ContactSensor'
assert_contains "src/platform.ts" 'priceThreshold'

echo ""
echo "--- src/accessory.ts ---"
assert_contains "src/accessory.ts" 'ProductPriceAccessory'
assert_contains "src/accessory.ts" 'ContactSensor'
assert_contains "src/accessory.ts" 'CONTACT_NOT_DETECTED'
assert_contains "src/accessory.ts" 'CONTACT_DETECTED'

echo ""
echo "--- config.schema.json ---"
assert_contains "config.schema.json" '"pluginAlias"'
assert_contains "config.schema.json" 'ShopSavvyPriceDrop'
assert_contains "config.schema.json" '"apiKey"'
assert_contains "config.schema.json" '"priceThreshold"'
assert_contains "config.schema.json" '"products"'
assert_contains "config.schema.json" 'shopsavvy.com/data'

echo ""
echo "--- README.md (no pricing language) ---"
assert_not_contains "README.md" 'credit'
assert_not_contains "README.md" 'pricing'

echo ""
echo "--- LICENSE ---"
assert_contains "LICENSE" 'MIT License'
assert_contains "LICENSE" 'Monolith Technologies'

echo ""
echo "=== Results: $PASS passed, $FAIL failed ==="
if [ "$FAIL" -gt 0 ]; then
  exit 1
fi
echo "All tests passed!"
