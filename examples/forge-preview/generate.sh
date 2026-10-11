#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
revision=a4ee81ef8ab7ca7760960d93640cebe5e04ed4ba
upstream="$PWD/generated/forge-upstream"
if [ ! -d "$upstream/.git" ]; then
  git clone https://github.com/cloudflare/forge.git "$upstream"
  git -C "$upstream" checkout --detach "$revision"
fi
test "$(git -C "$upstream" rev-parse HEAD)" = "$revision"
bun run api:export
bun examples/forge-preview/prepare.mjs
pnpm --dir "$upstream" install --frozen-lockfile
# The upstream package build embeds a baseline spec even for positional input.
cp generated/forge-input.json "$upstream/openapi.json"
cp generated/forge-input.json "$upstream/packages/cloudflare-fern-config/fern/openapi.json"
pnpm --dir "$upstream" --filter @cloudflare/forge-transformer-sdk-ts build
node "$upstream/packages/cloudflare-forge-transformer-sdk-ts/dist/cli.js" generated/forge-input.json --out generated/forge
bun examples/forge-preview/surfaces.mjs
cp -R examples/forge-preview/docs generated/forge/docs
cp generated/forge-input.json generated/forge/docs/openapi.json
cp generated/forge/sdk/sdk-map.json generated/forge/docs/sdk-map.json
ln -s "$upstream/packages/docs-site/node_modules" generated/forge/docs/node_modules
printf 'Outputs: %s/generated/forge\n' "$PWD"
