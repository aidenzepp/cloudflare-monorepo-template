# Forge output preview

This isolated experiment connects the template's generated OpenAPI contract to
Cloudflare Forge at commit `a4ee81ef8ab7ca7760960d93640cebe5e04ed4ba`.
It does not change the application API or deployment workflow.

## What you can inspect

| Output              | Location                                   | Producer                                                                                  |
| ------------------- | ------------------------------------------ | ----------------------------------------------------------------------------------------- |
| Original contract   | `generated/openapi.json`                   | Existing Effect exporter                                                                  |
| Generation metadata | `generated/forge-input.json`               | `prepare.mjs`, a separate copy with Fern naming metadata                                  |
| Typed SDK           | `generated/forge/sdk/`                     | Upstream Forge transformer and Cloudflare's vendored Fern fork                            |
| Operation map       | `generated/forge/sdk/sdk-map.json`         | Upstream Forge, inspecting the generated SDK source                                       |
| Runnable CLI        | `generated/forge/cli/template.mjs`         | This example's custom transformer using Forge's command model and emit/finalize lifecycle |
| SDK example         | `generated/forge/sdk-example.mjs`          | This example's transformer                                                                |
| Docs application    | `generated/forge/docs/`                    | Copied Astro renderer plus upstream `astro-fern` and `fern-forge`                         |
| Docs data           | `generated/forge/docs/public/_astro-fern/` | Upstream docs loader                                                                      |
| Built docs          | `generated/forge/docs/dist/`               | Astro build; Cloudflare SSR bundle and static assets                                      |

The docs loader derives endpoint descriptions, response schemas, navigation data,
operation JSON, Markdown, and `llms.txt` from OpenAPI. The small Astro renderer
supplies HTML layout and HTTP/SDK/CLI snippet renderers. It is independent of the
template's existing Scalar page. No guides or tutorials are inferred from schemas.

## Run from the repository root

Requirements: the template's pinned Bun, Node 22 or newer, pnpm 10.27.0, Git,
and network access for the initial upstream clone and dependency install.
Docker and Cloudflare account credentials are not required.

```sh
bun install --frozen-lockfile
bun run forge:generate
bun run forge:docs
```

Open `http://127.0.0.1:4327/`. Endpoint pages include:

- `/api/healthz/methods/get/`
- `/api/llms/methods/get/`
- `/api/healthz/methods/get.md`
- `/llms.txt`

The generated website is an Astro application, not a single exported HTML file.
Its build is local and does not deploy anything:

```sh
cd generated/forge/docs
../../forge-upstream/packages/docs-site/node_modules/.bin/astro build
```

Stop the docs server before regenerating or building, because generation replaces
`generated/forge` and the build updates Astro's content/cache artifacts:

```sh
cd generated/forge/docs
../../forge-upstream/packages/docs-site/node_modules/.bin/astro dev stop
```

## Try the generated clients

```sh
bun generated/forge/cli/template.mjs --help
bun generated/forge/cli/template.mjs healthz get --base-url http://localhost:8787
bun generated/forge/cli/template.mjs llms get --base-url http://localhost:8787
bun generated/forge/sdk-example.mjs http://localhost:8787
```

Replace the example origin with an actual running instance of the template API.
The docs server on port 4327 serves documentation, not the API implementation.

For account-free verification against the actual Worker, build assets and run:

```sh
bun run build
bun run forge:verify
```

This uses Alchemy's native Effect-aware local workerd harness, waits for readiness,
checks both SDK calls and both CLI commands, checks rejection of an unknown
command, and destroys the local test stack. It prints the CLI responses.
It uses its own `test-forge-local` stage and does not deploy cloud resources.

## Experiment boundaries

- The current contract has two parameter-free GET endpoints. The preview CLI
  supports those operations and rejects unsupported shapes at generation time;
  it is not a general-purpose CLI generator or the Cloudflare `cf` executable.
- SDK output retains the upstream `CloudflareApiClient` name and custom
  Cloudflare envelope handling. Do not adopt it as a production application SDK
  without checking naming, response handling, authentication, and error contracts.
- Snippet renderers cover these current operations. Requests with parameters or
  bodies need a deliberate extension and additional boundary verification.
- All generated artifacts and the upstream checkout are ignored. Commit the
  experiment's source and regeneration command, not the generated SDK runtime.
- The template's existing dependency versions and lockfile remain unchanged.
  The upstream install uses its own frozen pnpm lockfile under `generated/`.
- `bun run check` includes a separate syntax/style lint pass for this standalone
  JavaScript experiment. The application retains its existing type-aware lint and
  TypeScript check. The preview runs against upstream dependencies outside that
  TypeScript project, with generated-client and docs runtime verification.
- Nothing is published, pushed, or deployed by these commands.

Sources: [Forge](https://github.com/cloudflare/forge),
[SDK transformer](https://github.com/cloudflare/forge/blob/a4ee81ef8ab7ca7760960d93640cebe5e04ed4ba/packages/cloudflare-forge-transformer-sdk-ts/scripts/generate-from-openapi.ts),
[docs engine](https://github.com/cloudflare/forge/blob/a4ee81ef8ab7ca7760960d93640cebe5e04ed4ba/packages/astro-fern/README.md).
