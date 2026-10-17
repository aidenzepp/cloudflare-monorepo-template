# Central auth foundation

Status: design for review; compatibility check required before implementation.

## Outcome and boundaries

Add one `apps/auth` Cloudflare Worker as the authentication authority for trusted applications under one parent domain. It alone binds the auth D1 database and constructs Better Auth. Other Workers validate sessions through its HTTP interface over service bindings. Application databases store stable auth user IDs as logical references; there are no cross-database foreign keys.

```mermaid
flowchart LR
  Browser[Browser: Better Auth client] -->|credentialed HTTPS| Auth[Auth Worker]
  Browser --> API[API Worker]
  API -->|service binding: session lookup| Auth
  Auth --> AuthDB[(Private auth D1)]
  API --> AppDB[(Application data)]
  API --> Principal[Request-local CurrentPrincipal]
```

Identity validation belongs to auth. Project access and other application permissions belong to the application. `created_by` comes from the validated principal, never a caller-supplied identity. Shared types express dependencies; they do not replace runtime validation or prevent trusted server code from deliberately supplying a fake principal.

The first milestone excludes sign-in provider selection, email delivery, login UI/framework, organization models, account-deletion behavior, and unrelated-domain SSO/OIDC. Existing API endpoints remain public unless explicitly selected for protection.

## We are following Alchemy

The [Better Auth tutorial](https://alchemy.run/better-auth/tutorial/part-1/) is the starting pattern, supplemented by its database and middleware guides. We will use supported integrations rather than create an authentication framework. The tutorial combines authentication and application APIs in one Worker; our separation and migration ownership require these explicit adaptations:

| Tutorial part | Retain | Adapt or defer |
| --- | --- | --- |
| [1: Auth service](https://alchemy.run/better-auth/tutorial/part-1/) | Native Better Auth Effect service, Alchemy Worker/resource composition | Dedicated auth Worker; Drizzle database adapter instead of tutorial's Kysely-backed D1 adapter; preserve current stack/state conventions |
| [2: HTTP routes](https://alchemy.run/better-auth/tutorial/part-2/) | Better Auth's HTTP handler and Effect HTTP routing | Mount auth routes in auth Worker only; use installed signatures, not mechanically copied snippets |
| [3: Browser client](https://alchemy.run/better-auth/tutorial/part-3/) | Stock framework-neutral `createAuthClient` and its operations | Explicit auth origin and credentials across sibling origins; defer tutorial form/assets |
| [4: Protected API](https://alchemy.run/better-auth/tutorial/part-4/) and [middleware guide](https://alchemy.run/better-auth/guides/http-api-middleware/) | Native `HttpApiMiddleware.Service`, typed errors, request-local identity | Remote session lookup replaces the example's in-process `auth.getSession()` |
| [5: GitHub](https://alchemy.run/better-auth/tutorial/part-5/) | Available provider integration | Deferred; no provider is selected by this design |
| [6: Deployment](https://alchemy.run/better-auth/tutorial/part-6/) | Stable secrets, explicit origins, persistence verification | Existing template stages/CI and reviewed SQL; cloud deployment remains a separate authorized operation |

This is tutorial-based implementation with two necessary seams: Drizzle-owned migrations and a remote session consumer. Alchemy's native Better Auth service runs inside the Worker holding its database dependency; it is not an out-of-process auth client.

## Ground truth and compatibility gate

Baseline: `4e0446ea6aa96d95775c555105ae4ecac4e314d2`; `package.json` pins Alchemy `2.0.0-beta.81`, Effect `4.0.1`, Bun `1.4.2`. Auth dependencies are not installed. `docs/onboarding.md`, `AGENTS.md`, `alchemy.run.ts`, and `apps/api/src/app/worker.ts` own current construction and testing conventions. A filename/content search of the reachable Obsidian vault found no matching Cloudflare/Alchemy project note.

Evidence checked on 2026-10-17:

- The [npm package page](https://www.npmjs.com/package/%40alchemy.run/better-auth) lists a published matching `2.0.0-beta.81` release. [Upstream main's manifest](https://github.com/alchemy-run/alchemy/blob/main/packages/better-auth/package.json) is already `beta.83`; its workspace/catalog peer declarations do not establish published beta.81 compatibility. Direct registry metadata retrieval failed in this environment. Exact published peers, exports, and the D1/Drizzle combination still need verification; no install or pin change was performed.
- Installed `node_modules/alchemy/src/Cloudflare/Bridge.ts` exports `fromCloudflareFetcher` and `toHttpClient` from `Cloudflare/Fetcher.ts`. These provide the native service-binding-to-Effect-HTTP transport. `Cloudflare/Workers/WorkerBinding.ts` includes Worker resources as binding targets.
- Installed `Cloudflare/D1/Database.ts` accepts a migration directory and applies pending migrations; `Cloudflare/D1/ApplyMigrations.ts` owns execution. Installed `Drizzle/Schema.ts` can generate SQL during deployment, which does not satisfy our review-before-apply requirement by itself.
- Installed `Drizzle/D1.ts` provides an Effect-aware query client. The [Better Auth Drizzle guide](https://alchemy.run/better-auth/databases/drizzle/) requires ordinary Promise-based Drizzle for its adapter, not that Effect proxy. Its detailed example uses Postgres; a working D1 composition must be proved, not inferred from that example.
- Installed Effect's `AGENTS.md`, layer-composition example, HTTP example, and middleware APIs support `Context.Service`, `Layer`, schema decoding, and request-local authentication dependencies.

Before product edits: inspect published beta.81 metadata/source, choose compatible pinned Better Auth/Drizzle/Kit/adapter versions, and prove the adapter can acquire a raw D1 binding per request. Preserve current Alchemy/Effect pins. If the matching package cannot support the design, report the exact incompatibility and obtain a dependency decision; do not silently upgrade or substitute a custom server.

## Shared exports and composition

Proposed `packages/auth` exports are design names, not existing Alchemy APIs. Adding this package requires deliberately extending the root workspace configuration, which currently includes only `apps/*`.

| Export | Consumer contract |
| --- | --- |
| `client` | Browser-safe factory around `better-auth/client`, accepting public auth origin and configured client plugins; ordinary Better Auth operations remain available |
| `contracts` | Minimal principal/runtime response schemas and public inferred types; no server, database, secret, or provisioning imports |
| `effect` | `RemoteSessions`, `Authentication` middleware, `CurrentPrincipal`; depends on an Effect `HttpClient` and public origin configuration |
| `cloudflare` | Small runtime adapter composing the native binding bridge with `RemoteSessions`; provisioning resources stay in app/infra modules |

Type-only inference can connect selected Better Auth fields/plugins to the client without importing server code at runtime. Browser bundle verification must prove that separation. Plugins needing client counterparts are configured explicitly, not discovered remotely.

At provisioning time the stack provisions auth D1, migrations, auth Worker, and the API-to-auth service binding. Only auth receives D1 and signing-secret dependencies. At runtime auth provides the native Better Auth service with a request-aware raw Drizzle database adapter. The API provides `RemoteSessions` through the binding transport. No session query runs while constructing layers or planning infrastructure.

`RemoteSessions` returns a decoded principal-or-null plus response cookies, or an authentication-service failure. Middleware reads the current request, performs lookup, then supplies `CurrentPrincipal` only around that request's downstream effect. A protected domain operation requires this service in its Effect environment. No process-global current-user layer or shared mutable cookie jar is permitted.

## Cookies, refresh, and failures

Use the standard Better Auth session endpoint over both public HTTPS and the private fetch binding; do not invent RPC or a second session protocol. Forward session cookies per request, with the configured auth origin as the target. Do not forward arbitrary incoming hosts or trust user identity headers. Disable cross-request session caching initially so revocation is not silently weakened.

Session responses require runtime Schema decoding, including wire dates where relevant. Preserve every returned `Set-Cookie` separately on the consumer response, including refresh or cookie clearing on a signed-out result; do not comma-join cookies or cache responses with session data. Verify those headers survive failure responses and the native bridge. See [Better Auth session management](https://better-auth.com/docs/concepts/session-management).

Missing/invalid/expired sessions become 401 for protected endpoints. Transport failure, unexpected status, or malformed auth response becomes a typed 503, never anonymous success. Public endpoints need no auth dependency. Optional-auth consumers may accept null but must retain lookup failures. Trace lookup outcomes/latency without logging cookies, tokens, or credentials.

Production cookie sharing uses an explicitly configured parent domain, secure HttpOnly cookies, exact trusted origins, credentialed requests, and credentialed CORS with no wildcard origin. Cookie scope and trusted origins are different settings; Better Auth's CSRF/origin checks remain enabled. Sharing parent-domain cookies makes every participating sibling part of the trust boundary. See [cookies](https://better-auth.com/docs/concepts/cookies) and [security](https://better-auth.com/docs/reference/security).

## Schema and migration ownership

The auth app owns one canonical Drizzle schema and one committed SQL history. Auth configuration/plugins feed Better Auth's schema generator; Drizzle Kit produces SQL for review; Alchemy's D1 resource applies those committed files before code requiring them. The native Better Auth Drizzle layer leaves automatic migration disabled (`migrate: false`); do not also run its Kysely/D1 automatic migrator. See [Drizzle integration](https://alchemy.run/better-auth/databases/drizzle/) and [migration guide](https://alchemy.run/better-auth/guides/migrations/).

Adding a plugin is a schema change, not a runtime switch alone. Review generated table/field changes, defaults, indexes, and backfills against existing users. Renames, required fields, and destructive changes need explicit data-preserving SQL and staged rollout where old instances still run. Keep resource identities, stage, state, signing secret, and applied migration history stable. Never regenerate an initial schema over an existing database. Once Alchemy applies migrations, it owns their applied-history bookkeeping; do not alternate independent migration runners.

Auth-internal queries can use Alchemy's Effect Drizzle integration against the same canonical tables after compatibility is proved. Consumer apps receive identity contracts only, not auth table access. User deletion and application-owned records need a future explicit lifecycle policy; no cascade across databases is assumed.

## Isolation, proof, and first milestone

Local tests use the existing Alchemy/Bun workerd harness with isolated local D1, both Workers, and their real binding. Local origins use discovered ports and appropriate local cookies, not production cookie-domain settings. Ports do not isolate cookies, so parallel runs also need distinct cookie names/hosts or independent browser contexts. Preview stages get their own auth database, secrets, binding target, and cookie namespace/scope; never production auth or broad shared production cookies. Cross-origin browser cookie behavior needs a real browser proof on controlled sibling hosts; a service-binding test cannot establish CORS/cookie correctness.

First implementation milestone, after compatibility is settled: a provider-neutral auth Worker/private D1 with reviewed initial migrations, a stock typed client export, and the remote Effect session boundary exercised by a test-only protected handler. Public API behavior remains intact. Controlled fixture users/sessions prove authentication without choosing a production login provider. This is an infrastructure/session milestone, not a usable end-user sign-in release.

Acceptance and focused verification:

1. Real two-Worker tests prove valid, missing, expired, revoked, and malformed sessions; unavailable auth fails closed; concurrent users cannot leak request-local identity.
2. Renewal/clearing cookies survive the remote transport and final responses, including unauthorized responses. Browser checks separately prove allowed/denied origins and sibling-cookie behavior before claiming shared login works.
3. A populated auth D1 fixture survives an additive/plugin-shaped migration with IDs and existing sessions preserved; repeated application is idempotent. Destructive migration proposals stop for review.
4. Provisioning/bundle inspection proves consumers have no auth D1 or signing-secret binding and browser exports include no server runtime. Typechecking proves protected operations require a principal dependency.
5. The integration owner runs the existing repository hygiene ladder: `bun run check`, `bun run build`, then `bun test apps infra`. Narrow implementation checks remain with their units. Cloud integration remains explicitly invoked on isolated `test-…` stages, never production.

No checks above have been executed for this design-only change. Implementation acceptance requires actual receipts, not this proposed verification list.

## Decisions and stop conditions

- Blocking product edits: published integration compatibility and concrete pinned dependency set. If unsupported, bring back the smallest evidence-backed choice.
- Blocking usable sign-in, not the foundation: first provider and its policies; shared login UI versus per-app UI; frontend framework if UI work begins.
- Blocking shared-domain deployment/browser acceptance: actual trusted origins, controlled domain, cookie scope, and preview-host policy. Do not invent production domains.
- Deferred until exposed: account deletion, cross-app profile updates, organizations, and unrelated-domain SSO. Their absence does not authorize destructive defaults.

Stop for a design decision if implementation needs auth D1 in a consumer, another auth authority, changed pinned Alchemy/Effect versions, a custom replacement for an unverified built-in, data loss, or an unselected production login method. No cloud resources, credentials, or external state are changed by this design.
