#!/usr/bin/env sh
# Bundles the validator benchmark the way a server build would ship it, then runs it.
set -e
mkdir -p dist
npx esbuild scripts/bench-validator.ts --bundle --platform=node --format=esm --outfile=dist/bench-validator.mjs --log-level=warning
node dist/bench-validator.mjs "${1:-30}"
