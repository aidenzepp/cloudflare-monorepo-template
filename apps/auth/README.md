# Auth

A standalone authentication application with an `AuthApi` Worker, D1 `AuthDb`, and an Effect `Auth` service with email/password and GitHub sign-in enabled. Better Auth handles `/api/auth` and its descendants; Effect's schema-backed HTTP API serves public `GET /api/healthz` and protected `GET /api/me` endpoints. The same Worker serves a browser form for creating accounts, signing in, reading sessions, and signing out.

For GitHub sign-in, register a local [GitHub OAuth application](https://github.com/settings/applications/new) with the URL printed by Alchemy as its homepage and `${url}/api/auth/callback/github` as its callback. With the current local port, these are `http://localhost:1337` and `http://localhost:1337/api/auth/callback/github`. Use a separate OAuth application for production.

Copy the root `.env.example` to `.env` and replace both placeholders with that OAuth application's client ID and client secret. Both values are required during Auth layer construction; Alchemy discovers and binds them to the Worker. `Config.Redacted` keeps the secret redacted until Better Auth needs it. The root `.env` is ignored by Git; neither value belongs in browser code. Alchemy's automatic signing secret remains separate.

Run from the repository root:

```sh
bun run build:auth
bun run dev:auth
```

Open the printed URL to use the form. Create an account and read the session, sign out, try an incorrect password, and then sign in with the correct password. Use **Call protected API** before signing in to see “Sign in first.”, then after signing in to read your account email. **Sign in with GitHub** starts the native provider flow and returns to `/`. Its session works with the same protected API. Better Auth owns the callback and its built-in error page. The page and auth endpoints share an origin, so the browser sends session cookies automatically.

`bun run build:auth` follows the tutorial's browser-target Bun build and writes `public/ui.js`. Rebuild after changing `src/features/auth/client.ts` or `src/features/auth/ui.ts`; the generated bundle is ignored by Git. The root `bun run build` also builds these assets before local Worker tests. The browser client imports Better Auth's browser client only, not the server Auth service or its database configuration.

Use the URL printed by Alchemy and verify it with `curl`. The command selects `infra/stacks/auth.ts` and stage `dev`. The stack name derives from the shared project identity as `${Project.stackName}-auth`. This stack uses `Alchemy.localState()`; preserve `.alchemy/` to retain resource identities and the signing secret. It is separate from the root API stack and its deployment workflow.

`GET /api/healthz` returns `{"ok":true}` without requiring a session or querying storage. It reports liveness, not database readiness. `GET /api/auth/get-session` returns `null` for an anonymous request; Better Auth retains its own error responses and session cookies.

| Responsibility                             | Location                                                               |
| ------------------------------------------ | ---------------------------------------------------------------------- |
| D1 database                                | `src/platform/database.ts`                                             |
| Auth service                               | `src/features/auth/auth.ts`                                            |
| Shared auth configuration                  | `src/app/config.ts`                                                    |
| Public endpoint contracts                  | `src/app/api.ts`                                                       |
| Application API and routing                | `src/app/api.ts`, `src/app/http.ts`                                    |
| Current user and authentication middleware | `src/features/auth/current-user.ts`, `src/features/auth/middleware.ts` |
| Worker assembly                            | `src/app/worker.ts`                                                    |
| Browser auth client and form actions       | `src/features/auth/client.ts`, `src/features/auth/ui.ts`               |
| Public sign-in page                        | `public/index.html`                                                    |
| Infrastructure stack                       | `../../infra/stacks/auth.ts`                                           |

The `@auth/*` alias follows the template's import conventions. The Better Auth integration matches the pinned Alchemy release, and the Worker compatibility date matches the template's local workerd support. Alchemy owns the D1 binding, signing secret, and schema migrations; no custom adapter or auth tables are needed.

`PublicApi` declares public application endpoints, and `PublicLive` supplies their handlers. `HttpLive` builds that application API independently of Better Auth. Worker initialization resolves `Auth` and builds the application router once per isolate. Each request follows the tutorial's dispatch: paths equal to `AuthConfig.basePath` or beneath it go directly to Better Auth; other requests use the application router. Query strings are removed only for this path check, and Better Auth receives the original request with its cookies and query intact.

The shared `AuthConfig` object supplies the base path to both Better Auth and Worker dispatch. The HTTP platform follows the existing API Worker's JSON-only pattern because Alchemy's `Http.Platform` installs a no-op filesystem; `src/platform/http.ts` documents that adaptation. Native Cloudflare telemetry carries the `healthz.get`, `auth.getSession`, and `me.get` spans.

`bun test apps/auth` provisions the real Worker and D1 in local emulation, checks healthz, anonymous sessions, session-cookie forwarding, protected user responses, sign-out revocation, public browser assets, and route boundaries, then destroys the test resources. Its stack and stage are separate from development state. A test-only `ConfigProvider.fromUnknown` supplies synthetic GitHub credentials, so local tests do not require real OAuth secrets or contact GitHub. The provider test checks authorization URL, callback, and state-cookie construction; a real GitHub login still requires completing the browser authorization flow.

`PrivateApi` applies the tutorial’s `Authentication` middleware to `/api/me`. Each request reads its own session and supplies `CurrentUser` to the handler. The response includes only `id`, `name`, and `email`. Missing sessions return `401 Unauthorized`; session lookup errors or defects return `503 AuthenticationUnavailable` without internal diagnostics. Public healthz and Better Auth routes remain outside this middleware. Focused in-memory HTTP tests verify both failure paths and continued public health access.

The form and actions follow the tutorial. Page titles use the reusable app name, source imports use the template's aliases, and form values pass through `Schema` to meet lint requirements. The tutorial's required DOM assertions and rejected-promise handlers have documented, file-local lint exceptions; no global lint rules change.

Based on [Alchemy's Better Auth guide, Part 1](https://alchemy.run/better-auth/tutorial/part-1/), [Part 2](https://alchemy.run/better-auth/tutorial/part-2/), [Part 3](https://alchemy.run/better-auth/tutorial/part-3/), [Part 4](https://alchemy.run/better-auth/tutorial/part-4/), and [Part 5](https://alchemy.run/better-auth/tutorial/part-5/).
