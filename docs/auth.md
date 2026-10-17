# Shared authentication

The template follows [Alchemy’s Better Auth tutorial](https://alchemy.run/better-auth/tutorial/part-1/) with its [native Cloudflare D1 layer](https://alchemy.run/better-auth/databases/cloudflare-d1/). Auth runs in its own Worker and owns its own database. Application Workers use a service binding to validate sessions; they receive neither the auth database nor its signing secret.

This is a provider-neutral foundation. No sign-in provider or UI is selected, and existing API endpoints remain public. Local tests exercise seeded sessions; they do not establish a deployed, usable sign-in flow.

```mermaid
flowchart LR
  Browser[Browser / Better Auth client] --> Auth[Auth Worker]
  API[API Worker] -->|Service binding / session lookup| Auth
  Auth --> AuthDb[(Private auth D1)]
  API --> AppDb[(Future application database)]
```

## Ownership and versions

| Surface                                       | Owning source                                                                   |
| --------------------------------------------- | ------------------------------------------------------------------------------- |
| Better Auth options and native Effect service | [apps/auth/src/app/auth.ts](../apps/auth/src/app/auth.ts)                       |
| Native handler, self URL, and D1 layer        | [apps/auth/src/app/worker.ts](../apps/auth/src/app/worker.ts)                   |
| Private D1 resource                           | [apps/auth/src/platform/database.ts](../apps/auth/src/platform/database.ts)     |
| Validated origins                             | [apps/auth/src/platform/config.ts](../apps/auth/src/platform/config.ts)         |
| Stage cookie policy                           | [infra/config/auth.ts](../infra/config/auth.ts)                                 |
| Shared service-binding assembly               | [packages/auth/src/cloudflare.ts](../packages/auth/src/cloudflare.ts)           |
| Lightweight authority identifier              | [apps/auth/src/app/worker-resource.ts](../apps/auth/src/app/worker-resource.ts) |
| Public package exports                        | [packages/auth/package.json](../packages/auth/package.json)                     |

The pinned runtime dependencies are `alchemy` and `@alchemy.run/better-auth` **2.0.0-beta.81**, `better-auth` **1.7.5**, `effect` **4.0.1**, and `kysely` **0.29.4**. Kysely supports the native persistence/migration integration; there is no Drizzle schema or migration pipeline for auth. The workspace SDK package is `@template/auth`, and the authority app is `@template/auth-worker`.

## Database evolution

[Alchemy’s migration guide](https://alchemy.run/better-auth/guides/migrations/) owns the deployment procedure. Change Better Auth options or plugins in the auth app. The native integration derives a schema fingerprint and registers a migration Action that compares the required schema with the existing database. It applies supported missing tables, columns, and indexes before the updated Worker deploys. No generated SQL migration files are required for this path, and migration code does not run during requests or planning. Cloud migrations use D1’s HTTP API; local tests use the simulator.

Keep **stack, stage, state, database resource identity, and Better Auth instance ID stable** when upgrading an installation. The current resource names are `Auth`, `AuthDb`, and the default Better Auth ID `BetterAuth`. Its generated `BetterAuthSecret` is an Alchemy Random resource that persists across deploys. Renaming identities, discarding state, or creating a new stage can create a different installation; these are not schema upgrades. Do not rotate or replace the secret as incidental configuration cleanup.

For schema changes with existing users:

1. Inspect the expected schema changes and their compatibility with both old and new code. Existing Workers may serve traffic while the migration runs.
2. Back up the database and rehearse against a populated copy before production changes.
3. Let the native migration Action handle supported additions. An unchanged fingerprint skips it; a forced deployment reruns comparison without bypassing safety checks.
4. Plan renames, backfills, type conversions, deletion, and new required values explicitly. Use a deliberate data migration and maintenance window when necessary; the native additive mechanism cannot infer those transformations.

Rolling back Worker code does not undo database changes. A failed deployment is not proof that every database action was rolled back. Keep old-code compatibility or prepare a verified recovery procedure. Do not switch off native migrations to conceal a failure or run a second schema owner against the same tables.

The [migration witness](../apps/auth/tests/migrations.test.ts) exercises a stable, populated local D1 through optional-field and test-plugin model/index additions. Existing user/session IDs, token, and signed-cookie lookup survive; repeated migration is skipped and forced comparison reports no changes. Adding a required column to populated users fails with `BetterAuthMigrationError`, including when forced, and the witness checks the existing data after recovery. This proves those local cases, not arbitrary transformations, cloud backups, or production rollback.

## Consumer APIs

| Import                           | Exports and use                                                                                                                                        |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `@template/auth/client`          | `createAuthClient({ baseURL })`: framework-neutral stock Better Auth SDK with credentials included                                                     |
| `@template/auth/contracts`       | `Principal`, `AuthenticatedSession`, `Session`, and their public schema types                                                                          |
| `@template/auth/effect`          | `RemoteSessions`, `remoteSessionsLayer`, `Authentication`, `authenticationLayer`, `CurrentUser`, typed failures, and `SessionLookup`                   |
| `@template/auth/effect/sessions` | Session-service exports without importing HTTP API middleware                                                                                          |
| `@template/auth/cloudflare`      | `authenticationForWorker(AuthWorker)` for native consumer assembly; `remoteSessionsFromFetcher(fetcher, { baseURL })` for an existing fetch capability |

Use `@auth-client/*` source aliases inside this checkout; package consumers use the export paths above. Browser imports must stay under `/client` or `/contracts`; never import authority implementation, D1 resources, or server transport into a browser bundle. The SDK exposes normal Better Auth methods, but enabled server providers determine which sign-in methods work. This wrapper does not yet configure client plugins or custom-field inference; add matching public client configuration when a server plugin needs it. See [Alchemy’s client tutorial](https://alchemy.run/better-auth/tutorial/part-3/).

For a plain Effect HTTP transport, provide `HttpClient.HttpClient` to `remoteSessionsLayer({ baseURL })`. For a server-shaped Effect fetch capability, use `remoteSessionsFromFetcher`. Raw Cloudflare Fetchers first pass through Alchemy’s `fromCloudflareFetcher`; the helper is not a replacement raw Fetch API adapter. The canonical `baseURL` describes the auth authority even when a service binding routes requests internally.

### Native Worker composition

Follow [Alchemy’s Worker Layer pattern](https://alchemy.run/infrastructure-as-effects/runtime/#three-ways-to-declare-a-runtime): the lightweight `AuthWorker` identifier lives separately from the default implementation Layer created by `AuthWorker.make(...)`. Only stack composition imports the implementation. Consumers statically import the identifier and the shared function:

```ts
import { AuthWorker } from "@auth/app/worker-resource";
import { authenticationForWorker } from "@template/auth/cloudflare";
import * as Effect from "effect/Effect";

// Within the consuming Worker constructor:
Effect.gen(function* constructConsumer() {
  const authentication = yield* authenticationForWorker(AuthWorker);
  // Provide authentication to the app's HTTP handler layers.
});
```

The function registers the native service binding and scalar routing outputs during construction. It returns a deferred request Layer providing `RemoteSessions` and `Authentication`; environment decoding waits until request execution. There is no per-app binding module, import callback, dynamic import, or second auth server.

Composition roots supply the implementation Layer and yield the identifier:

```ts
import AuthWorkerLive from "@auth/app/worker";
import { AuthWorker } from "@auth/app/worker-resource";

Effect.gen(function* () {
  const auth = yield* AuthWorker;
  const api = yield* ApiWorker;
  return { authUrl: auth.url, url: api.url };
}).pipe(Effect.provide(AuthWorkerLive));
```

The API and test consumer use Alchemy’s native class Worker form so their construction requirements can reference a typed Worker identifier. Logical resource IDs, native D1 migration identities, and runtime session behavior remain the same. The shared package imports no application implementation.

### Protecting operations deliberately

Follow [Alchemy’s middleware guide](https://alchemy.run/better-auth/guides/http-api-middleware/), using the remote service instead of in-process auth calls. Add `.middleware(Authentication)` to the intended Effect HTTP API endpoint/group and provide `authenticationLayer` with `RemoteSessions`. The API Worker constructs and provides its auth layer through `authenticationForWorker(AuthWorker)`; no current public contract opts into authentication.

Protected operations yield `CurrentUser` and therefore require it in their Effect environment. Its `userId` and `sessionId` come from a validated remote session. A caller-provided user ID does not satisfy that runtime boundary. See the [type witness](../packages/auth/tests/current-user.type-test.ts) and [two-Worker consumer fixture](../apps/auth/tests/fixtures/consumer-worker.ts) for complete native composition examples. Application permission checks remain the application’s responsibility.

`RemoteSessions.lookup(headers)` forwards only the current request’s Cookie header, validates matching session/user IDs, and returns a principal or a successful anonymous result plus cookie updates. Authentication middleware converts anonymous results into `Unauthenticated` (401); transport, status, decoding, or identity failures become `AuthServiceUnavailable` (503). It relays refresh/clear cookies through Effect’s pre-response hook, including typed downstream failures. Direct session-service callers must also relay cookie updates, including those retained on unavailable failures. No shared cookie jar, session cache, or automatic retry is installed.

Cookies use Effect’s name-keyed model: separate names and attributes are preserved, but same-name cookies with different paths are unsupported. Provider diagnostics and response cookies are private error state, not public JSON; do not log raw credentials or provider causes.

Future application databases store stable user IDs by value, such as `projects.created_by`. There is no cross-database foreign key to auth tables, and application Workers cannot join or mutate the auth database. Define user deletion and retained application-data policy before implementing those workflows.

## Origins, cookies, and deployment boundaries

The stack outputs `authUrl` and `url`. Alchemy’s `Worker.URL` binds the auth Worker’s own discovered origin to `AUTH_ORIGIN`, including the native local URL. The `http://localhost:3000` fallback in config is for schema assembly; it is not a fixed deployed auth URL. Consumers obtain the authority URL through a named scalar output and route through the native service binding.

| Setting                | Current policy                                                                                                     |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `AUTH_ORIGIN`          | Runtime native self-URL binding; also supply the canonical origin during provisioning when enabling shared cookies |
| `AUTH_TRUSTED_ORIGINS` | Exact allowed browser origins; defaults to an empty array; no wildcard, credentials, path, query, or fragment      |
| `AUTH_COOKIE_DOMAIN`   | Defaults to host-only cookies; explicit lowercase parent domain accepted only in `prod`                            |
| `AUTH_COOKIE_PREFIX`   | Defaults to `template-auth-<stage>`; nonproduction overrides must end in `-<stage>`                                |

Settings use Effect Config/Schema and Alchemy’s Worker binding discovery; supplying an invalid value fails instead of silently falling back. See [configuration](alchemy/configuration.md). Preserve Better Auth’s CSRF and origin checks.

Shared sibling-subdomain login requires HTTPS, an explicit parent cookie domain, and every configured origin under that parent. When provisioning with `AUTH_COOKIE_DOMAIN=example.com`, also supply the deployment-process setting `AUTH_ORIGIN=https://auth.example.com`. Stack construction validates these settings before the runtime `Worker.URL` binding resolves; omitting that construction input leaves the localhost fallback and correctly rejects shared cookies. Establish the actual custom domain/routes so the discovered runtime authority origin matches the canonical provisioning origin before deploying shared-domain login. Only trusted applications should participate in that cookie boundary. Deployment must also establish the actual custom domains/routes and verify credentialed browser requests and origin/CORS behavior. Those routes and production-browser proofs are not configured by this foundation. Browser credentials alone do not create the required cookie or origin policy. See [Better Auth cookies](https://better-auth.com/docs/concepts/cookies).

Preview, test, and development stages reject a shared cookie domain and isolate cookie names by stage. Host-only defaults prevent accidental production cookie sharing, but do not promise cross-host shared-browser login in previews. Existing `workers.dev` URLs are not a substitute for an owned shared parent domain. See [stage definitions](../infra/config/stages.ts).

## Installed-version adaptations

The native facilities remain the owners: `BetterAuth`, `CloudflareD1`, the deploy-only migration Action, `Random`, `Workers.FetchBinding`, `fromCloudflareFetcher`, `toHttpClient`, and Effect HTTP API middleware/response hooks.

At beta.81, keeping the whole auth Worker resource as a runtime Output would serialize its configuration and authority into the consumer. The shared assembly registers the native fetch binding only during deployment and carries only named scalar binding-name/origin outputs into the consumer. Static imports reference the lightweight Worker identifier, while the default implementation Layer is provided only at stack composition. At request time, the raw service binding uses the official Alchemy bridges. The URL output must be bound directly so resource dependency discovery sees it. The auth stage also uses an explicitly named scalar output: default keys derived from printed Effect source are unstable between planner and runtime bundles. These constraints are documented beside [the shared consumer assembly](../packages/auth/src/cloudflare.ts) and [auth construction](../apps/auth/src/app/auth.ts), with pinned upstream source links.

## Local evidence and remaining gates

After building assets, the focused account-free witnesses are:

```sh
bun test apps/auth/tests/migrations.test.ts
bun test apps/auth/tests/session-boundary.test.ts packages/auth/tests/binding-isolation.test.ts
```

The existing migration witness covers native schema evolution. The static Worker Layer refactor’s focused witness runs the six two-Worker session cases and six production API cases using production auth construction, the shared consumer assembly, real signed D1 sessions, and local workerd. It covers missing/valid/expired/revoked/tampered sessions, concurrent-user isolation, SDK session lookup/sign-out against the discovered origin, renewal/clearing on success and typed errors, and unavailable/malformed responses. Actual generated resource metadata and emitted source maps from both the test consumer and production API demonstrate that consumers have no auth D1, signing secret, or authority server implementation. The source inventory permits only the lightweight auth Worker identifier from the auth app, which may also be tree-shaken. The harness destroyed its local resources after each witness.

The project-wide hygiene gate is pending at this documentation checkpoint; focused receipts do not claim the full suite passed. No cloud deployment, provider flow, UI, shared-domain browser journey, or production backup/recovery has been proven. Cloud integration remains an explicit isolated-stage operation; follow [testing](alchemy/cloudflare/testing.md) and [CI/CD](alchemy/cloudflare/ci-cd.md) before provisioning resources.
