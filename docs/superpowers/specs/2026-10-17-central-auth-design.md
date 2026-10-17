# Central auth foundation

Status: provider-neutral foundation implemented and locally verified on 2026-10-17. Check, build, and all 84 tests pass at `7cdbb8d`; aggregate review and its targeted correction are accepted. Provider/UI selection, shared-domain browser acceptance, and cloud deployment remain deferred. See the implementation plan for closeout evidence.

Static Worker refactor: implemented in `2777fc9` using Alchemy’s native Worker Layer pattern, static imports, and shared consumer wiring. Focused proof passed 12 tests / 60 assertions; G1 (`7b3c6bd8`) recorded passing build, lint, typecheck, and all 84 tests with local cleanup. Final `check` verification remains pending after the refactor-plan formatting correction. Aggregate review `240d4942` (`clean_pass`) and architecture review `380bcb6d` (`proceed`) were accepted. See the [refactor closeout](../plans/2026-10-17-auth-worker-layer-refactor.md#implementation-closeout).

## Outcome and boundaries

Add one `apps/auth` Cloudflare Worker as the authentication authority for trusted applications under one parent domain. It alone binds the auth D1 database and constructs Better Auth. Other Workers validate sessions through its HTTP interface over service bindings. Application databases store stable auth user IDs as logical references; there are no cross-database foreign keys.

```mermaid
flowchart LR
  Browser[Browser: Better Auth client] -->|credentialed HTTPS| Auth[Auth Worker]
  Browser --> API[API Worker]
  API -->|service binding: session lookup| Auth
  Auth --> AuthDB[(Private auth D1)]
  API --> AppDB[(Application data)]
  API --> Principal[Request-local CurrentUser]
```

Identity validation belongs to auth. Project access and other application permissions belong to the application. `created_by` comes from the validated principal, never a caller-supplied identity. Shared types express dependencies; they do not replace runtime validation or prevent trusted server code from deliberately supplying a fake principal.

The first milestone excludes sign-in provider selection, email delivery, login UI/framework, organization models, account-deletion behavior, and unrelated-domain SSO/OIDC. Existing API endpoints remain public unless explicitly selected for protection.

## We are following Alchemy

The [Better Auth tutorial](https://alchemy.run/better-auth/tutorial/part-1/) is the starting pattern, supplemented by its database and middleware guides. We will use supported integrations rather than create an authentication framework. The tutorial combines authentication and application APIs in one Worker; our separate auth authority requires these explicit adaptations:

| Tutorial part                                                                                                                                            | Retain                                                                   | Adapt or defer                                                                                                       |
| -------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| [1: Auth service](https://alchemy.run/better-auth/tutorial/part-1/)                                                                                      | Native Better Auth Effect service, Alchemy Worker/resource composition   | Dedicated auth Worker using the tutorial's native `CloudflareD1` layer; preserve current stack/state conventions     |
| [2: HTTP routes](https://alchemy.run/better-auth/tutorial/part-2/)                                                                                       | Better Auth's HTTP handler and Effect HTTP routing                       | Mount auth routes in auth Worker only; use installed signatures, not mechanically copied snippets                    |
| [3: Browser client](https://alchemy.run/better-auth/tutorial/part-3/)                                                                                    | Stock framework-neutral `createAuthClient` and its operations            | Explicit auth origin and credentials across sibling origins; defer tutorial form/assets                              |
| [4: Protected API](https://alchemy.run/better-auth/tutorial/part-4/) and [middleware guide](https://alchemy.run/better-auth/guides/http-api-middleware/) | Native `HttpApiMiddleware.Service`, typed errors, request-local identity | Remote session lookup replaces the example's in-process `auth.getSession()`                                          |
| [5: GitHub](https://alchemy.run/better-auth/tutorial/part-5/)                                                                                            | Available provider integration                                           | Deferred; no provider is selected by this design                                                                     |
| [6: Deployment](https://alchemy.run/better-auth/tutorial/part-6/)                                                                                        | Stable secrets, explicit origins, persistence verification               | Existing template stages/CI and native additive migrations; cloud deployment remains a separate authorized operation |

This follows the native D1 tutorial, with a remote session consumer as the necessary application adaptation. Drizzle is explicitly deferred until a concrete auth requirement justifies it. Alchemy's native Better Auth service runs inside the Worker holding its database dependency; it is not an out-of-process auth client.

## Ground truth and compatibility gate

Baseline: `4e0446ea6aa96d95775c555105ae4ecac4e314d2`; `package.json` pins Alchemy `2.0.0-beta.81`, Effect `4.0.1`, Bun `1.4.2`. Auth dependencies are not installed. `docs/onboarding.md`, `AGENTS.md`, `alchemy.run.ts`, and `apps/api/src/app/worker.ts` own current construction and testing conventions. A filename/content search of the reachable Obsidian vault found no matching Cloudflare/Alchemy project note.

Evidence checked on 2026-10-17:

- The tutorial specifies matching `alchemy` and `@alchemy.run/better-auth` releases, Better Auth `1.7.5`, and Kysely. Its native composition is `BetterAuth(...)` provided with `CloudflareD1(AuthDb)`; that layer supplies runtime connectivity and registers the migration action. Kysely is an adapter dependency; application code need not construct a client.
- An earlier npm package-page inspection established a published `@alchemy.run/better-auth@2.0.0-beta.81` release. Exact published peers/exports remain unverified: registry curl failed DNS, and web registry/tag fetches were unavailable in this planning pass. Latest documentation is evidence for the intended integration, not proof of beta.81 source compatibility.
- Installed `node_modules/alchemy/src/Cloudflare/Bridge.ts` exports `fromCloudflareFetcher` and `toHttpClient` from `Cloudflare/Fetcher.ts`. `toHttpClient` converts an Effect fetch service into an Effect HTTP client; a native Worker fetch binding may already provide that fetch service, so do not add a redundant conversion. `Cloudflare/Workers/WorkerBinding.ts` admits Worker resources as binding targets.
- The [native migration guide](https://alchemy.run/better-auth/guides/migrations/) describes a deploy action that compares required auth schema, applies missing tables/columns/indexes before updating the host, and uses the local simulator during development. Plugin fields/model names/indexes participate in its fingerprint. Incompatible changes fail; force is not a data-preservation mechanism.
- Installed Effect APIs support `Context.Service`, `Layer`, schema decoding, request-local middleware dependencies, and native HTTP cookie handling. Existing Worker/testing conventions are authoritative for the pinned version.

The first implementation unit installs only exact compatible auth dependencies, records the actual package metadata/source and proves native D1 session handling locally. Prefer `@alchemy.run/better-auth@2.0.0-beta.81` and tutorial Better Auth `1.7.5`; select and pin Kysely against the actual published peer range. Do not upgrade Alchemy or Effect. If the package conflicts with these pins or lacks the documented native integration, report the exact incompatibility before a replacement or upgrade. Package retrieval failure is an infrastructure blocker, not a reason to implement a custom server.

## Shared exports and composition

Proposed `packages/auth` exports are design names, not existing Alchemy APIs. Adding this package requires deliberately extending the root workspace configuration, which currently includes only `apps/*`.

| Export       | Consumer contract                                                                                                                                              |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `client`     | Browser-safe factory around `better-auth/client`, accepting public auth origin and configured client plugins; ordinary Better Auth operations remain available |
| `contracts`  | Minimal principal/runtime response schemas and public inferred types; no server, database, secret, or provisioning imports                                     |
| `effect`     | `RemoteSessions`, `Authentication` middleware, `CurrentUser`; depends on an Effect `HttpClient` and public origin configuration                                |
| `cloudflare` | Small runtime adapter composing the native binding bridge with `RemoteSessions`; provisioning resources stay in app/infra modules                              |

Type-only inference can connect selected Better Auth fields/plugins to the client without importing server code at runtime. Browser bundle verification must prove that separation. Plugins needing client counterparts are configured explicitly, not discovered remotely.

At provisioning time the stack provisions auth D1, migrations, auth Worker, and the API-to-auth service binding. Only auth receives D1 and signing-secret dependencies. At runtime auth provides the native Better Auth service through `CloudflareD1(AuthDb)`. The API provides `RemoteSessions` through the binding transport. No session query runs while constructing layers or planning infrastructure.

`RemoteSessions` returns a decoded principal-or-null plus response cookies, or an authentication-service failure. Middleware reads the current request, performs lookup, then supplies `CurrentUser` only around that request's downstream effect. A protected domain operation requires this service in its Effect environment. No process-global current-user layer or shared mutable cookie jar is permitted.

## Cookies, refresh, and failures

Use the standard Better Auth session endpoint over both public HTTPS and the private fetch binding; do not invent RPC or a second session protocol. Forward session cookies per request, with the configured auth origin as the target. Do not forward arbitrary incoming hosts or trust user identity headers. Disable cross-request session caching initially so revocation is not silently weakened.

Session responses require runtime Schema decoding, including wire dates where relevant. Preserve every returned `Set-Cookie` separately on the consumer response, including refresh or cookie clearing on a signed-out result; do not comma-join cookies or cache responses with session data. Verify those headers survive failure responses and the native bridge. See [Better Auth session management](https://better-auth.com/docs/concepts/session-management).

Missing/invalid/expired sessions become 401 for protected endpoints. Transport failure, unexpected status, or malformed auth response becomes a typed 503, never anonymous success. Public endpoints need no auth dependency. Optional-auth consumers may accept null but must retain lookup failures. Trace lookup outcomes/latency without logging cookies, tokens, or credentials.

Production cookie sharing uses an explicitly configured parent domain, secure HttpOnly cookies, exact trusted origins, credentialed requests, and credentialed CORS with no wildcard origin. Cookie scope and trusted origins are different settings; Better Auth's CSRF/origin checks remain enabled. Sharing parent-domain cookies makes every participating sibling part of the trust boundary. See [cookies](https://better-auth.com/docs/concepts/cookies) and [security](https://better-auth.com/docs/reference/security).

## Schema and migration ownership

The authorized static-Worker refactor follows Alchemy's [Worker Layer pattern](https://alchemy.run/infrastructure-as-effects/runtime/#three-ways-to-declare-a-runtime): a lightweight `AuthWorker` identifier is statically imported by consumers, while its default `.make(...)` implementation Layer is supplied by stack composition. Shared `@template/auth/cloudflare` wiring owns native binding registration and deferred request-layer assembly; apps select the authority without duplicating platform wiring. The identifier contains no database, secret or auth-server implementation. Preserve native resource identities and actual emitted-binding/bundle isolation proof. See the [bounded refactor plan](../plans/2026-10-17-auth-worker-layer-refactor.md).

The auth app owns its Better Auth configuration/plugins and private D1. Keep the native automatic migration mechanism enabled; do not introduce Drizzle, Drizzle Kit, generated auth schemas, a parallel SQL migration history, or a second migration runner. Alchemy supplies the deploy-time D1 connection and compares the Better Auth-required schema before updating the Worker. No migration runs on incoming requests or during infrastructure planning. See [native D1](https://alchemy.run/better-auth/databases/cloudflare-d1/) and [migrations](https://alchemy.run/better-auth/guides/migrations/).

Adding a plugin changes the required schema and its migration fingerprint. Native migrations handle supported additive changes and skip unchanged schema; repeated execution against a current schema must preserve data. Keep stack, stage, resource IDs, state, signing secret, database identity and model names stable during upgrades. Do not confuse a new stage/database with migrating existing users.

Native migrations do not infer renames, conversions or backfills. Before a non-additive change, design a data-preserving rollout, back up and rehearse against a populated copy, and decide how explicit transformations coordinate with the native owner. Existing Worker versions may still run while migration applies; code rollback does not undo schema changes. Stop before data loss or a competing schema manager. Drizzle can be reconsidered later for a demonstrated requirement; its introduction would be a separate ownership decision.

Consumer apps receive identity contracts, never auth table/database access. User deletion and application-owned records need a future explicit lifecycle policy; no cascade across databases is assumed.

## Isolation, proof, and first milestone

Local tests use the existing Alchemy/Bun workerd harness with isolated local D1, both Workers, and their real binding. Local origins use discovered ports and appropriate local cookies, not production cookie-domain settings. Ports do not isolate cookies, so parallel runs also need distinct cookie names/hosts or independent browser contexts. Preview stages get their own auth database, secrets, binding target, and cookie namespace/scope; never production auth or broad shared production cookies. Cross-origin browser cookie behavior needs a real browser proof on controlled sibling hosts; a service-binding test cannot establish CORS/cookie correctness.

First implementation milestone: a provider-neutral auth Worker/private D1 with native initial/additive migrations, a stock typed client export, and the remote Effect session boundary exercised by a test-only protected handler. Public API behavior remains intact. Controlled fixture users/sessions prove authentication without choosing a production login provider. This is an infrastructure/session milestone, not a usable end-user sign-in release.

Acceptance and focused verification:

1. Real two-Worker tests prove valid, missing, expired, revoked, and malformed sessions; unavailable auth fails closed; concurrent users cannot leak request-local identity.
2. Renewal/clearing cookies survive the remote transport and final responses, including unauthorized responses. Browser checks separately prove allowed/denied origins and sibling-cookie behavior before claiming shared login works.
3. A populated auth D1 fixture survives an additive/plugin-shaped migration with IDs and existing sessions preserved; repeated application is idempotent. Destructive migration proposals stop for review.
4. Provisioning/bundle inspection proves consumers have no auth D1 or signing-secret binding and browser exports include no server runtime. Typechecking proves protected operations require a principal dependency.
5. The integration owner runs the existing repository hygiene ladder: `bun run check`, `bun run build`, then `bun test apps infra`. Narrow implementation checks remain with their units. Cloud integration remains explicitly invoked on isolated `test-…` stages, never production.

No checks above have been executed for this design-only change. Implementation acceptance requires actual receipts, not this proposed verification list.

## Decisions and stop conditions

- First implementation boundary: matching dependency/native-adapter proof. Further units depend on its concrete source and runtime receipt; if unsupported, bring back the smallest evidence-backed choice.
- Blocking usable sign-in, not the foundation: first provider and its policies; shared login UI versus per-app UI; frontend framework if UI work begins.
- Blocking shared-domain deployment/browser acceptance: actual trusted origins, controlled domain, cookie scope, and preview-host policy. Do not invent production domains.
- Deferred until exposed: account deletion, cross-app profile updates, organizations, and unrelated-domain SSO. Their absence does not authorize destructive defaults.

Stop for a design decision if implementation needs auth D1 in a consumer, another auth authority, changed pinned Alchemy/Effect versions, a custom replacement for an unverified built-in, data loss, or an unselected production login method. No cloud resources, credentials, or external state are changed by this design.
