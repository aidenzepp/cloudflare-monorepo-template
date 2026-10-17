# Static auth Worker Layer refactor

Status: implemented in `2777fc9` and independently reviewed on 2026-10-17. Baseline: `40bacbc37bd885cc618b5b4d1e512232b5a58b5a`. Final formatting/check verification remains pending after this documentation correction; see closeout below.

## Outcome and invariants

Replace the inline auth Worker/dynamic consumer import with Alchemy's native lightweight Worker identifier plus default implementation Layer. Move reusable consumer binding and runtime assembly into `@template/auth/cloudflare`; consumers statically select the authority and provide the returned request layer. Keep the existing HTTP session protocol, native D1 migrations, `CurrentUser`, 401/503/cookie behavior, public API routes and all dependency pins.

Preserve logical IDs `Auth`, `AuthDb`, `Api`, `BetterAuthSecret`, native migration action/model names, stack/stage identities, and named scalar bindings `AuthStage`, `AuthServiceBindingName`, `AuthServiceOrigin`. No new database, secret, auth authority, provider, UI, cache, RPC, migration manager or deployment. Consumer bundles/bindings must contain no auth database, secret or server implementation.

## Native source and exact composition

Read the [runtime guide](https://alchemy.run/infrastructure-as-effects/runtime/#three-ways-to-declare-a-runtime) and installed `node_modules/alchemy/src/Cloudflare/Workers/Worker.ts:1661` (Worker Layer example), `:2390` (`Worker<Self, Shape>()(id)` and `.make` signatures), `node_modules/alchemy/src/Runtime.ts:29` (default Layer entrypoint), and `node_modules/alchemy/src/Cloudflare/Workers/Fetch.ts` (registration and resource-closing fetcher).

- Add `apps/auth/src/app/worker-resource.ts` exporting the lightweight named `AuthWorker` class using `Cloudflare.Worker<AuthWorker, Shape>()("Auth")`. Its fetch shape uses type-only Effect request/response references. It imports no auth implementation/configuration/database.
- Keep `apps/auth/src/app/worker.ts` as the deployable entrypoint. Its default export becomes `AuthWorker.make(existingProps, existingConstructor)`. Keep `main: import.meta.url`, `AUTH_ORIGIN: Worker.URL`, compatibility, native D1 layer and telemetry unchanged. This default is a Layer, not a yieldable Worker resource.
- Stacks statically import the identifier and default implementation separately, yield the identifier, and provide the implementation Layer to the stack body using `Effect.provide(AuthWorkerLive)`. This applies to the production, integration and local-test stacks, including stacks reaching auth transitively through API.
- Use the identifier-only module in consumers. The implementation's default remains statically imported only by composition roots. No dynamic imports, import callbacks, registry or fallback.

### Shared public API and timing

Export `authenticationForWorker(worker)` from the existing `@template/auth/cloudflare` subpath. It is an honestly named function returning an Effect of the deferred request Layer providing `Authentication | RemoteSessions`; `worker` is the yieldable native Worker identifier, preserving its dependency requirements in the inferred generic signature. Use the installed native Worker/Effect types; no `any`-typed resolver contract. Keep `remoteSessionsFromFetcher` as the existing lower-level export.

During the function's construction Effect, perform the existing native `Workers.Fetch` registration and named scalar Output binding only in the deployment branch, then capture `WorkerEnvironment`. Return the existing deferred runtime Layer that decodes the scalar binding name/origin and raw fetch capability and composes `remoteSessionsFromFetcher` with `authenticationLayer`. Provide `Workers.FetchBinding` internally.

This preserves two separate lifetimes: infrastructure registration occurs during construction, while environment decoding waits until request execution. Beta.81's own `Worker.URL` accessor documents exec-only environment values at `Worker.ts:1320–1378`; `FetchBinding` similarly resolves its fetcher per call. Eagerly decoding env during deployment/cold construction or registering bindings only inside the request router is incorrect. The Effect-returning function preserves this native timing without a new service that merely wraps a request Layer. The operator explicitly made `.make` naming optional; the native Worker implementation itself still uses `.make` and is an actual Layer.

Consumer construction becomes the following shape (implementation supplies full imports/types):

```ts
const authentication = yield * authenticationForWorker(AuthWorker);
// Existing HTTP assembly provides this deferred request layer.
```

Delete `apps/api/src/platform/auth.ts`; both production API and the real test consumer import the shared service and static identifier directly. The package must never import `@auth/*` or any application implementation. Preserve the native raw-fetch bridge/scalar-output adaptation: the pinned native Fetch function closes over its whole resource, so do not capture that returned function into runtime code without new emitted-bundle proof.

## Source inventory

Read-only inventory executed against the baseline:

```sh
rg -l 'AuthWorker|ApiWorker|auth/app/worker|api/app/worker|makeApiAuthenticationLayer|apps/api/src/platform/auth.ts|apps/auth/src/' --glob '*.ts' alchemy.run.ts apps infra packages test
```

Complete output (order is immaterial):

```text
infra/stacks/integration.ts
apps/api/src/platform/auth.ts
alchemy.run.ts
apps/api/src/app/worker.ts
packages/auth/tests/binding-isolation.test.ts
apps/api/tests/worker.test.ts
apps/auth/tests/worker.test.ts
apps/auth/tests/fixtures/auth-worker.ts
apps/auth/tests/fixtures/consumer-worker.ts
apps/api/src/platform/http/validation/middleware.test.ts
apps/auth/src/app/worker.ts
```

The validation middleware test imports only `HttpPlatformStub`; inspect it but it needs no edit. New source paths and shared tests/docs are enumerated in the unit scope below. Migration fixtures use their own Worker and unchanged auth options; preserve their native identity witness and rerun at the gate.

## R1 — One atomic auth integration refactor

**Repositories:** this template only. **Depends on:** accepted delivery audit of this amendment. **Integrable:** yes, as one atomic commit. **Risk:** high, resource identity and consumer authority serialization.

**write_scope:** `apps/auth/src/app/worker-resource.ts` (new), `apps/auth/src/app/worker.ts`, `packages/auth/src/cloudflare.ts`, `packages/auth/src/cloudflare.test.ts`, `packages/auth/tests/binding-isolation.test.ts`, `apps/api/src/platform/auth.ts` (delete), `apps/api/src/app/worker.ts`, `alchemy.run.ts`, `infra/stacks/integration.ts`, `apps/api/tests/worker.test.ts`, `apps/auth/tests/worker.test.ts`, `apps/auth/tests/fixtures/auth-worker.ts`, `apps/auth/tests/fixtures/consumer-worker.ts`, `apps/auth/tests/session-boundary.test.ts`, `docs/auth.md`. No dependency or lockfile changes.

**edit:** Apply the native Worker/function shapes above, update every stack providing the native implementation Layer, remove duplicated app wiring, and document the actual shared interface and remaining beta.81 bridge adaptation.

**done_when:** static imports only; constructor/request timing preserved; native resources retain identities; production API stays public; real signed-session/SDK/cookie/fault tests still use the production auth implementation and shared consumer layer; actual consumer provider state still lacks D1/signing secret; source-map checks allow only `apps/auth/src/app/worker-resource.ts` under auth sources and reject auth implementation/config/database and Better Auth server dependencies. Assert the shared Cloudflare module is present instead of the retired API platform module. The lightweight identifier may be tree-shaken, so do not require its source-map presence. Keep existing actual emitted-state assertions, migration preservation and browser-boundary checks intact. Extend actual production API local-stack proof to inspect its fresh binding/bundle artifacts as well, using the same isolation helper; a passing test-only consumer is insufficient.

**sanity:** `bun test apps/auth/tests/session-boundary.test.ts packages/auth/tests/binding-isolation.test.ts` after current assets exist. This exercises real workerd/D1/service bindings and records nonzero tests and cleanup; the isolation file is a helper exercised by the session witness, not an independent test count. No project-wide gate on the Hand.

**do_not:** modify auth schemas/options/errors/session middleware, add compatibility aliases, change resource identity, weaken actual binding/secret absence checks, deploy or run cloud integration. If native Layer composition changes physical resources or needs different pins, stop with evidence.

## G1 — Separate verification owner

After R1 commits, run `bun run check`, `bun run build`, then `bun test apps infra packages` serially. Record current tip, nonzero test counts, real workerd cleanup, migration preservation, browser isolation, production API regressions, and two-Worker/provider-state/bundle assertions. These are gate-owned future commands; no product checks were executed by this planning seat. The Hand's focused witness and gate-owned full ladder have different scopes.

Freeze implementation range from `40bacbc` through the final accepted tip. Send range, paths and R1/G1 receipts to an evidence-honesty Auditor and strategic CTO reviewer; no default suite replay. Resolve findings on their named boundary. No push/deployment is authorized.

## Implementation closeout

R1 landed in `2777fc9`: native Worker implementation Layer, static identifier imports, and shared consumer wiring. The focused real-Worker witness passed 12 tests / 60 assertions, including binding and emitted-bundle isolation. G1 (`7b3c6bd8`) recorded passing build, lint, typecheck, and all 84 tests with local cleanup at that source tip; `bun run check` stopped on formatting in this plan. This documentation-only correction leaves final `check` verification pending with G1.

Aggregate evidence review `240d4942` returned `clean_pass`; strategic architecture review `380bcb6d` returned `proceed`. Both were accepted. No source behavior, dependency, provider/UI/domain decision, push, or deployment changed in this closeout.
