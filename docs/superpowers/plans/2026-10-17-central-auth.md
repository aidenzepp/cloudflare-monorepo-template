# Central Auth Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. The operator chose Tugboat Mind/Hands; Vivi owns dispatch/acceptance. Repository-wide checks belong to a separate gate seat.

**Goal:** Add an isolated native Alchemy Better Auth/D1 authority with reusable browser and Effect consumers.

**Architecture:** Auth alone constructs Better Auth and owns D1/native migrations. Browsers use the stock SDK; server apps validate sessions through a native Worker fetch binding and supply a request-local principal. Application permissions stay application-owned.

**Tech Stack:** Bun 1.4.2, Alchemy 2.0.0-beta.81, Effect 4.0.1, matching Better Auth integration, Better Auth, Kysely, D1/workerd.

**Spec:** `docs/superpowers/specs/2026-10-17-central-auth-design.md`

## Completion record

Status: U1–U8 and G1 complete on 2026-10-17, on local branch `codex/central-auth`. The checklist below records the original delivery instructions; this closeout records the delivered outcomes.

- U1 native auth: `6f66121`; U2 client/contracts: `e12994a`; U3 remote sessions: `6c6dc01`; U4 middleware: `9183a2d`.
- U5 binding: `291f01d`, corrected by `e6bc4e5` and `f2f3ac4`; U6 real Worker witness: `00aaa9b`; U7 migration preservation: `0b3b406`; U8 docs: `156aa91`.
- Gate repairs: `6a6e939` and `7cdbb8d`. G1 at `7cdbb8d`: `bun run check`, `bun run build`, and `bun test apps infra packages` pass; 84 tests, 452 assertions, local workerd/D1 teardown complete.
- Aggregate audit `39e888c0` covered `ed18f91..156aa91`; its documentation residual AUTH-A1 was repaired and targeted review `2dbdc484` returned `clean_pass` through `7cdbb8d`. Architecture review `c0f679f3` returned `proceed`.
- Deferred risks have owners and triggers in Vivi: `f2e192d1` requires binding/bundle isolation checks on native integration upgrades; `e4872e74` requires controlled sibling-domain browser acceptance before shared-login deployment claims.
- No cloud deployment, remote push, main-branch merge, provider selection, or login UI is included in this milestone.

## Global Constraints

- Preserve Alchemy `2.0.0-beta.81`, Effect `4.0.1`, Bun `1.4.2`; pin added dependencies exactly.
- No Drizzle, second migration runner/auth authority, cross-database FK, or consumer auth-D1/signing-secret binding.
- Use tutorial-native `BetterAuth` + `CloudflareD1` automatic migrations, with no migration work on incoming requests.
- Provider-neutral foundation only: no selected provider, login UI/framework, email delivery, organizations or user-deletion policy.
- Existing public API routes remain public; protected demonstration routes and data seeds are test-only.
- Follow `AGENTS.md`, onboarding and local code/Effect/error/tracing/commit skills; aliases for new source imports.
- Implementation is already authorized. Changed pins, data loss, new authority boundaries or unselected providers still require a decision.
- No cloud deployment/dev/plan or cloud integration invocation as part of local proof.

## Review Focus

1. Anonymous sessions yield 401; unavailable/malformed auth yields typed 503 (U3/U4).
2. Renewal/clearing cookies survive bridge and error rendering as separate headers (U3/U4/U6).
3. Concurrent/cancelled requests cannot leak principal or cookie state (U3/U4/U6).
4. Native field/plugin evolution preserves existing users/sessions and stable identities (U7).
5. Browser bundles and consumers gain no server/database/secret authority (U2/U5/U6).

## Repo-aware baseline and native capabilities

Baseline: `ed18f91`. Auth dependencies/runtime are absent. Root workspace is `apps/*`; TypeScript includes no shared package/auth alias. API runtime is `apps/api/src/app/worker.ts`; `apps/api/tests/worker.test.ts` demonstrates account-free Alchemy workerd testing, readiness and cleanup. Root state/stage/provider conventions remain authoritative.

The [tutorial](https://alchemy.run/better-auth/tutorial/part-1/) specifies matching integration/Alchemy versions, Better Auth 1.7.5 and Kysely. Its composition is `BetterAuth(...)` provided by `CloudflareD1(AuthDb)`, which registers runtime D1 and migration action. The [migration guide](https://alchemy.run/better-auth/guides/migrations/) describes deploy-before-host additive schema updates and plugin/index fingerprinting. These latest docs are not proof of exact beta.81 compatibility. An earlier npm inspection reported a matching beta.81 package; registry curl failed DNS and web registry/tag retrieval failed in this planning pass. U1 obtains actual published peers/exports/source and proves compatibility, rather than requiring impossible pre-edit certainty.

Installed `alchemy/src/Cloudflare/Fetcher.ts` supplies `toHttpClient` for an Effect fetch service and `fromCloudflareFetcher` for raw bindings. Worker bindings support Worker resource targets. Use the direct native Worker fetch client if available; do not redundantly convert an already-Effect service. Effect Context/Layer, Schema, HttpApiMiddleware and HTTP cookies handle the remaining composition. The only custom seam is remote-session semantics/cookie handoff, because the tutorial's middleware calls an in-process auth service.

## Ordered Hand units

```mermaid
flowchart LR
  U1[U1 Native auth] --> U2[U2 SDK/contracts]
  U2 --> U3[U3 Remote sessions]
  U3 --> U4[U4 Middleware]
  U4 --> U5[U5 Stack/binding]
  U5 --> U6[U6 Runtime proof]
  U1 --> U7[U7 Migration proof]
  U6 --> U8[U8 Docs]
  U7 --> U8
  U8 --> G1[G1 Gates and audit]
```

Each ID occurs once below. All increments are integrable (`yes`); a failed compatibility proof reports blocked rather than committing broken scaffolding. U7 may overlap U2–U5 on disjoint tests; shared manifests/assembly stay serial. Each unit preserves global invariants and ends with one focused sanity check, conventional commit and Vivi receipt. No Hand runs G1.

### U1: Native D1 auth Worker and dependency proof

**Outcome:** Real native auth Worker migrates fresh local D1 and serves the standard anonymous session endpoint.

**write_scope:** `package.json`, `bun.lock`, `tsconfig.json`, `vite.config.ts`, `apps/auth/package.json`, `apps/auth/src/app/auth.ts`, `apps/auth/src/app/worker.ts`, `apps/auth/src/platform/database.ts`, `apps/auth/src/platform/config.ts`, `apps/auth/src/platform/config.test.ts`, `apps/auth/tests/worker.test.ts`.

**depends_on:** none. **risk:** high, published compatibility and native bootstrap. **integrable:** yes.

**Interfaces:** `AuthDb = Cloudflare.D1.Database("AuthDb")`; default `AuthWorker` is native Effect Worker named `Auth`; `Auth` is typed Context service around `BetterAuth(...)`. `makeAuthOptions(config: AuthRuntimeConfig)` centralizes provider-neutral configuration. Config contains canonical origin, exact trusted origins, cookie prefix, optional parent domain (host-only local/preview versus explicit shared-domain production).

- [ ] Verify checkout/dirt; create `codex/central-auth` if not already on the intended feature branch. Preserve foreign work.
- [ ] Obtain/install exact `@alchemy.run/better-auth@2.0.0-beta.81`, prefer tutorial `better-auth@1.7.5`, pin Kysely satisfying actual peers. Inspect installed exports, migration action, generated secret and D1 runtime hookup. Preserve current Alchemy/Effect pins; report concrete incompatibility or retrieval blocker instead of ignoring peers/upgrading/custom replacement.
- [ ] Add `@auth/*` alias and lint guidance. Write config tests rejecting malformed origins, wildcard credentialed origins and unsafe shared cookie scope. Local/preview cookies are host-only with stage-specific prefixes; explicit shared scope requires HTTPS/configured domains and retains CSRF checks.
- [ ] Write account-free native Worker test: automatic tables exist, GET `/api/auth/get-session` → 200/null; unsupported paths expose no seed endpoint; incoming requests do not invoke migrations. Use actual installed native harness/action APIs.
- [ ] Implement tutorial `BetterAuth`/`CloudflareD1` composition, stable resource IDs, generated secret, `nodejs_compat`, supported compatibility date and standard handler. No production provider enabled. Configuration uses native bindings/Effect Config at the boundary.
- [ ] Run `bun test apps/auth/src/platform/config.test.ts apps/auth/tests/worker.test.ts`; record nonzero tests and cleanup. Commit `feat(auth): add native Alchemy D1 auth Worker`.

**done_when:** Native anonymous session/bootstrap works under pinned versions; receipt records actual package/source/peer evidence and config behavior. Compile details inside this scope belong to Hand, not another speculative planning gate.

### U2: Shared SDK and public identity contracts

**write_scope:** `package.json`, `bun.lock`, `tsconfig.json`, `vite.config.ts`, `packages/auth/package.json`, `packages/auth/src/client.ts`, `packages/auth/src/contracts.ts`, `packages/auth/src/client.test.ts`, `packages/auth/tests/browser-boundary.test.ts`.

**depends_on:** U1. **risk:** medium, browser isolation. **integrable:** yes.

**Interfaces:** package `@template/auth`, subpaths `./client`, `./contracts`; add `packages/*` workspace, `packages` TypeScript/test discovery, `@auth-client/*` source alias. `createAuthClient({ baseURL: string })` returns stock framework-neutral client with credentials included and ordinary inferred SDK operations. Principal data is `{ userId: string; sessionId: string }`. Public runtime session schema accepts standard `{ user, session } | null`, requires nonempty used identity fields and `session.userId === user.id`; additional SDK fields remain allowed. Dates follow observed Better Auth JSON. No runtime import of server implementation for inference.

- [ ] Write factory/SDK assertions for canonical baseURL and credentials; retain normal SDK surface without enabling a production provider.
- [ ] Define shared schemas against U1's actual wire response and derive public types. Add package exports/aliases and extend root test script to `bun test apps infra packages`.
- [ ] Add browser bundle probe using Bun bundler metadata: client/contracts import neither server app, Alchemy provisioning, Kysely/D1 nor signing secrets. Test actual built dependency graph, not only source strings.
- [ ] Run `bun test packages/auth/src/client.test.ts packages/auth/tests/browser-boundary.test.ts`; commit `feat(auth): export shared client and identity contracts`.

**done_when:** Stock typed SDK usable; browser/public exports have no server/database authority.

### U3: Remote Effect session service

**write_scope:** `packages/auth/package.json`, `packages/auth/src/effect/sessions.ts`, `packages/auth/src/effect/sessions.test.ts`.

**depends_on:** U2. **risk:** high, fail-closed lookup. **integrable:** yes.

**Interfaces:** `RemoteSessions.lookup(headers: Headers.Headers): Effect.Effect<SessionLookup, AuthServiceUnavailable>`; `SessionLookup = { principal: Principal | null; setCookie: ReadonlyArray<string> }`. `remoteSessionsLayer({ baseURL: string }): Layer.Layer<RemoteSessions, never, HttpClient.HttpClient>`. Schema-backed unavailable error maps to 503, safe message `Authentication service is unavailable.`, and carries response cookies internally for middleware; cookies are excluded from public JSON. Configuration/transport can be shared, request identity cannot.

- [ ] Write injected HttpClient tests: valid → principal; 200/null → anonymous; transport failure/non-200/malformed JSON/schema or identity mismatch → tagged unavailable, never null.
- [ ] GET only canonical `/api/auth/get-session`; forward current cookie, not Host/arbitrary user headers. No cache, shared cookie jar or extra retry policy. Decode through Effect Schema; preserve causes only internally.
- [ ] Preserve separate Set-Cookie entries on valid/null/error responses through native cookie/header APIs; verify cookie updates are available even when decoding/status fails. Test concurrent cookies and interrupted request cancellation. Trace outcome/latency without credentials.
- [ ] Run `bun test packages/auth/src/effect/sessions.test.ts`; commit `feat(auth): add remote Effect session validation`.

**done_when:** Typed transport boundary validates real wire shape and distinguishes anonymous from failure, with cookie handoff intact.

### U4: Request-local authentication middleware

**write_scope:** `packages/auth/package.json`, `packages/auth/src/effect/middleware.ts`, `packages/auth/src/effect/middleware.test.ts`, `packages/auth/src/effect/principal.ts`, `packages/auth/tests/principal.type-test.ts`.

**depends_on:** U3. **risk:** high, identity and response scope. **integrable:** yes.

**Interfaces:** Context service `CurrentPrincipal` contains Principal. Native `Authentication` HttpApiMiddleware provides CurrentPrincipal and declares `Unauthenticated` (401, `Authentication is required.`) / `AuthServiceUnavailable` (503). `authenticationLayer` requires RemoteSessions, reads native current request during execution, and supplies principal only downstream. Export `./effect` re-exports services/middleware without Cloudflare dependency.

- [ ] Write in-memory HttpApi protected/public fixture: missing session → 401, unavailable → 503, valid → correct user; public route requires no auth service.
- [ ] Install native per-request response processing before failing lookup/invoking downstream so multiple clearing/renewal cookies survive 200, 401, 503 and downstream typed 4xx/5xx. Do not comma-join headers or expose cookies in errors.
- [ ] Test concurrent users, sequential user/anonymous and cancellation; no principal outside request scope. Add type witnesses that an operation yielding CurrentPrincipal cannot be assigned to an environment-free Effect and middleware supplies its handler requirement; G1 executes typecheck.
- [ ] Run `bun test packages/auth/src/effect/middleware.test.ts`; commit `feat(auth): provide request-local auth middleware`.

**done_when:** Native middleware enforces typed identity dependency and preserves response cookies on success/errors with no leakage.

### U5: Native binding and stack composition

**write_scope:** `packages/auth/package.json`, `packages/auth/src/cloudflare.ts`, `packages/auth/src/cloudflare.test.ts`, `apps/api/src/platform/auth.ts`, `apps/api/src/app/worker.ts`, `alchemy.run.ts`, `infra/config/auth.ts`, `infra/config/auth.test.ts`.

**depends_on:** U1, U4. **risk:** high, resource authority/stages. **integrable:** yes.

**Interfaces:** export `./cloudflare` with `remoteSessionsFromFetcher(fetcher, { baseURL: string })`, accepting exact native Effect fetch shape consumed by installed `Bridge.toHttpClient`, returning RemoteSessions layer. Raw binding uses `fromCloudflareFetcher` only when necessary. API platform integration owns acquiring AuthWorker binding and offers an opt-in Authentication layer. API Worker initialization assembles that native binding/runtime layer so the integration is reachable; authentication remains opt-in per protected route. Root stack retains `url`, adds `authUrl`.

- [ ] Bridge test asserts cookie/header multiplicity survives native fetch-to-client round trip; reuse U3 rather than reimplement lookup.
- [ ] Compose AuthWorker beside API, preserve stack/state/provider/comment identities. Resolve canonical origin from native Worker outputs/URL bindings. Assemble the platform auth binding/runtime layer during API Worker initialization, where native Worker binding registration has the required Worker context. API integration imports no AuthDb/native server service; keep existing public routes public.
- [ ] Test Effect Config stage rules: unique preview/test prefix, host-only default; no guessed production domain or broad production cookies in previews. Runtime config comes through binding/provider integration, not deployment process-env assumptions.
- [ ] Run `bun test packages/auth/src/cloudflare.test.ts infra/config/auth.test.ts`; commit `feat(auth): compose private auth Worker binding`.

**done_when:** Stack exposes separate auth authority; server layer can opt in without database/secret authority or public API changes.

### U6: Two-Worker/D1 emulator witness

**write_scope:** `apps/auth/tests/session-boundary.test.ts`, `apps/auth/tests/fixtures/consumer-worker.ts`, `apps/auth/tests/fixtures/auth-worker.ts`, `apps/auth/tests/fixtures/session-data.ts`, `packages/auth/tests/binding-isolation.test.ts`.

**depends_on:** U5. **risk:** high, runtime gaps. **integrable:** yes.

- [ ] Use Alchemy Test.make local-only stack with real D1 migrations, auth/consumer Workers, native service binding, readiness and cleanup. Consumer has test-only `/test/protected`; seed real user/session fixtures through verified native internal/test adapter or scoped D1 fixture access, never production seed routes.
- [ ] Assert valid/missing/expired/revoked/tampered sessions, two concurrent users and renewal/clearing cookies through final response, including typed downstream errors. SDK calls actual discovered auth URL. Fixture variants produce unavailable/malformed upstream and assert 503.
- [ ] Inspect actual local resource/bundle metadata with installed Alchemy inspection API: only auth has D1/generated secret, consumer has service binding. Source grep alone is insufficient. Keep fixture authority out of production stack.
- [ ] Run `bun test apps/auth/tests/session-boundary.test.ts packages/auth/tests/binding-isolation.test.ts`; record nonzero tests, emulator and cleanup. Commit `test(auth): prove isolated sessions across Workers`.

**done_when:** Real native transport/database/auth path passes; stubs alone cannot satisfy this unit.

### U7: Native migration preservation witness

**write_scope:** `apps/auth/tests/migrations.test.ts`, `apps/auth/tests/fixtures/migration-auth.ts`.

**depends_on:** U1. **risk:** high, existing-user data. **integrable:** yes.

- [ ] Use installed native migration action/harness to update the same local D1/resource/state identity sequentially. Baseline native config creates tables; seed known user/session IDs and live token.
- [ ] Update config with optional user `timezone` field and a test-only BetterAuthPlugin schema adding a model/index using actual installed types. Assert original users/session IDs/token survive and new column/model/index exist. Observe fingerprint/action change and repeat unchanged/forced action without loss. Never fake native migration by manually applying CREATE TABLE.
- [ ] Prove incompatible populated-data evolution fails through native migration with original data intact; force cannot bypass safety, requests never migrate. If simulator cannot execute the action, report exact gap rather than rebuilding a new DB and claiming preservation.
- [ ] Run `bun test apps/auth/tests/migrations.test.ts`; commit `test(auth): prove native migration data preservation`.

**done_when:** Actual native additive/plugin evolution and idempotence preserve populated identities/sessions; incompatibility fails safely.

### U8: Operator and consumer documentation

**write_scope:** `docs/auth.md`, `docs/onboarding.md`, `docs/README.md`, `docs/alchemy/cloudflare/README.md`.

**depends_on:** U6, U7. **risk:** low, overstated readiness. **integrable:** yes.

- [ ] Document actual exports/versions/native composition, SDK use and protected Effect operation; optional null versus unavailable semantics, cookie propagation and private D1 ownership. Link authoritative tutorial/migration references.
- [ ] Explain additive evolution versus deliberate backup/rehearsal/backfill work, stable identities, rollback not undoing schema, stage isolation and no cross-DB FK. Keep discovery concise; do not copy SDK endpoint contracts.
- [ ] State provider/UI/shared-domain production browser proof remain pending. Document only verified commands and receipts. Review snippets/links against actual exports and commit `docs(auth): explain native migrations and consumers`.

**done_when:** Documentation matches verified foundation; no usable-sign-in or shared-browser-login claim without the required later proof.

## G1: Gate-owned verification and aggregate review

Separate test/gate seat executes `bun run check`, `bun run build`, then `bun test apps infra packages` after final edits. This intentionally extends baseline `bun test apps infra` to shared-package tests; U2 updates the script. Confirm nonzero tests, compile-time negative witnesses, current assets, existing public API regressions, emulator backend and cleanup. Hands do not run this ladder. No product checks ran during planning; future-file sanity commands cannot execute until implementation creates them. A failing gate is routed to its cause without weakening the oracle.

Freeze `ed18f91` through final integrated tip with U1–U8/G1 receipts for evidence-honesty Auditor and CTO architecture review; no automatic suite replay. Pay particular attention to error cookies, request scope, actual migration mechanism and binding metadata. Residual findings get owners/recheck triggers before closure. Repo defines no separate merge mechanism: Hands commit scoped paths; if execution chooses isolated checkouts, Mind names integration owner before releasing unmerged work.

## Release posture and readiness

**Goal check: READY** for dependency proof followed by staged implementation. Exact package compatibility belongs to U1 and gates dependent units; compile details within its scope do not require another speculative plan. Self-review maps every spec boundary to U1 server/config, U2 SDK/contracts, U3 transport, U4 middleware/types, U5 binding/stages, U6 runtime/isolation, U7 preservation, U8 docs and G1 audits. IDs/scopes are unique and interfaces align.

No deployment is authorized. Future deployment needs explicit target confirmation, controlled sibling HTTPS hosts, trusted origins, stage-specific auth DB/secret/binding/cookies and actual browser CORS/CSRF/credentialed-cookie checks. Host-only workers.dev previews and service-binding tests cannot establish shared-domain browser login. Provider/UI/domain/account-lifecycle decisions are nonblocking for this foundation and remain deferred.
