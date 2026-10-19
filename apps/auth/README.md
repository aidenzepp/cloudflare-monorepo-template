# Auth

A standalone authentication application with an `AuthApi` Worker, D1 `AuthDb`, and an Effect `Auth` service with email/password enabled. Better Auth handles `/api/auth` and its descendants; Effect's schema-backed HTTP API serves the public `GET /api/healthz` endpoint.

Run from the repository root:

```sh
bun run dev:auth
```

Use the URL printed by Alchemy and verify it with `curl`. The command selects `infra/stacks/auth.ts` and stage `dev`. The stack name derives from the shared project identity as `${Project.stackName}-auth`. This stack uses `Alchemy.localState()`; preserve `.alchemy/` to retain resource identities and the signing secret. It is separate from the root API stack and its deployment workflow.

`GET /api/healthz` returns `{"ok":true}` without requiring a session or querying storage. It reports liveness, not database readiness. `GET /api/auth/get-session` returns `null` for an anonymous request; Better Auth retains its own error responses and session cookies.

| Responsibility              | Location                            |
| --------------------------- | ----------------------------------- |
| D1 database                 | `src/platform/database.ts`          |
| Auth service                | `src/features/auth/auth.ts`         |
| Shared auth configuration   | `src/app/config.ts`                 |
| Public endpoint contracts   | `src/app/api.ts`                    |
| Application API and routing | `src/app/api.ts`, `src/app/http.ts` |
| Worker assembly             | `src/app/worker.ts`                 |
| Infrastructure stack        | `../../infra/stacks/auth.ts`        |

The `@auth/*` alias follows the template's import conventions. The Better Auth integration matches the pinned Alchemy release, and the Worker compatibility date matches the template's local workerd support. Alchemy owns the D1 binding, signing secret, and schema migrations; no custom adapter or auth tables are needed.

`PublicApi` declares public application endpoints, and `PublicLive` supplies their handlers. `HttpLive` builds that application API independently of Better Auth. Worker initialization resolves `Auth` and builds the application router once per isolate. Each request follows the tutorial's dispatch: paths equal to `AuthConfig.basePath` or beneath it go directly to Better Auth; other requests use the application router. Query strings are removed only for this path check, and Better Auth receives the original request with its cookies and query intact.

The shared `AuthConfig` object supplies the base path to both Better Auth and Worker dispatch. The HTTP platform follows the existing API Worker's JSON-only pattern because Alchemy's `Http.Platform` installs a no-op filesystem; `src/platform/http.ts` documents that adaptation. Native Cloudflare telemetry carries the `healthz.get` span.

`bun test apps/auth` provisions the real Worker and D1 in local emulation, checks healthz, anonymous sessions, session-cookie forwarding, and route boundaries, then destroys the test resources. Its stack and stage are separate from development state.

Based on [Alchemy's Better Auth guide, Part 1](https://alchemy.run/better-auth/tutorial/part-1/) and [Part 2](https://alchemy.run/better-auth/tutorial/part-2/).
