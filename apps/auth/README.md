# Auth

A standalone authentication application with an `AuthApi` Worker, D1 `AuthDb`, and an Effect `Auth` service with email/password and GitHub sign-in enabled. Better Auth handles `/api/auth` and its descendants; Effect's schema-backed HTTP API serves public `GET /api/healthz` and protected `GET /api/me` endpoints. The same Worker serves a browser form for creating accounts, signing in, reading sessions, and signing out.

For GitHub sign-in, use one [GitHub OAuth application](https://github.com/settings/applications/new) whose homepage is the deployed auth origin and whose callback is `${productionOrigin}/api/auth/callback/github`. Better Auth's native OAuth proxy sends trusted local or staging sign-ins through that production callback and creates the resulting session in the originating environment's database.

Copy the root `.env.example` to the ignored `.env` and configure:

| Variable                         | Purpose                                                                       |
| -------------------------------- | ----------------------------------------------------------------------------- |
| `BETTER_AUTH_PRODUCTION_URL`     | The canonical deployed auth origin, reused by URL resolution and OAuth Proxy  |
| `BETTER_AUTH_OAUTH_PROXY_SECRET` | One dedicated shared proxy secret for trusted participating auth environments |
| `GITHUB_CLIENT_ID`               | The existing GitHub OAuth application's client ID                             |
| `GITHUB_CLIENT_SECRET`           | That application's client secret                                              |

`src/features/auth/config.ts` groups the Effect configuration definitions under `AuthEnvironment.betterAuth` and `AuthEnvironment.providers`. The Auth layer reads the object once during construction so Alchemy discovers Worker bindings. Both secrets stay `Redacted` until Better Auth consumes them; neither belongs in browser code. Alchemy continues generating each environment's separate signing secret.

`src/app/config.ts` owns static paths and trusted origins. Better Auth's dynamic `baseURL` derives its host allowlist from the production origin and those trusted origins, falling back to the same production URL. There is no second production URL setting. Add a staging origin to the shared trusted-origin list only when that environment and its code are trusted with the proxy's authentication authority. Keep the shared proxy secret out of untrusted contributor previews.

Run from the repository root:

```sh
bun run dev:auth
```

Open the printed URL to use the form. Create an account and read the session, sign out, try an incorrect password, and then sign in with the correct password. Use **Call protected API** before signing in to see “Sign in first.”, then after signing in to read your account email. **Sign in with GitHub** starts the native provider flow and returns to `/`. Its session works with the same protected API. Better Auth owns the callback and its built-in error page. The page and auth endpoints share an origin, so the browser sends session cookies automatically.

`bun run dev:auth` rebuilds the browser bundle before starting Alchemy. `bun run build:auth` follows the tutorial's browser-target Bun build and writes `public/ui.js`. Rebuild after changing `src/features/auth/client.ts` or `src/features/auth/ui.ts`; the generated bundle is ignored by Git. The root `bun run build` also builds these assets before local Worker tests. The browser client imports Better Auth's browser client only, not the server Auth service or its database configuration.

Use the URL printed by Alchemy and verify it with `curl`. The command selects `infra/stacks/auth.ts` and stage `dev`. The stack name derives from the shared project identity as `${Project.stackName}-auth`. This stack uses `Alchemy.localState()`; preserve `.alchemy/` to retain resource identities and the signing secret. It is separate from the root API stack and its deployment workflow.

`GET /api/healthz` returns `{"ok":true}` without requiring a session or querying storage. It reports liveness, not database readiness. `GET /api/auth/get-session` returns `null` for an anonymous request; Better Auth retains its own error responses and session cookies.

| Responsibility                             | Location                                                               |
| ------------------------------------------ | ---------------------------------------------------------------------- |
| D1 database                                | `src/platform/database.ts`                                             |
| Auth service                               | `src/features/auth/auth.ts`                                            |
| Shared auth configuration                  | `src/app/config.ts`                                                    |
| Documentation paths                        | `src/app/documentation.ts`                                             |
| Agent discovery contract and handler       | `src/features/llms/api.ts`, `src/features/llms/handlers.ts`            |
| Public endpoint contracts                  | `src/app/api.ts`                                                       |
| Application API and routing                | `src/app/api.ts`, `src/app/http.ts`                                    |
| Current user and authentication middleware | `src/features/auth/current-user.ts`, `src/features/auth/middleware.ts` |
| Worker assembly                            | `src/app/worker.ts`                                                    |
| Browser auth client and form actions       | `src/features/auth/client.ts`, `src/features/auth/ui.ts`               |
| Public sign-in page                        | `public/index.html`                                                    |
| Infrastructure stack                       | `../../infra/stacks/auth.ts`                                           |

`src/features/auth/config.ts` owns environment configuration; `src/app/config.ts` owns static choices shared across the app.

The `@auth/*` alias follows the template's import conventions. The Better Auth integration matches the pinned Alchemy release, and the Worker compatibility date matches the template's local workerd support. Alchemy owns the D1 binding, signing secret, and schema migrations; no custom adapter or auth tables are needed.

`PublicApi` declares public application endpoints, and `PublicLive` supplies their handlers. `HttpLive` builds that application API independently of Better Auth. Worker initialization resolves `Auth` and builds the application router once per isolate. Each request follows the tutorial's dispatch: paths equal to `AuthConfig.basePath` or beneath it go directly to Better Auth; other requests use the application router. Query strings are removed only for this path check, and Better Auth receives the original request with its cookies and query intact.

The shared `AuthConfig` object supplies the base path to both Better Auth and Worker dispatch. The HTTP platform follows the existing API Worker's JSON-only pattern because Alchemy's `Http.Platform` installs a no-op filesystem; `src/platform/http.ts` documents that adaptation. Native Cloudflare telemetry carries the `healthz.get`, `auth.getSession`, and `me.get` spans.

## Agent discovery and API reference

Public `GET /llms.txt` provides concise auth context and links to the application OpenAPI document at `/api/openapi.json`, the bundled Scalar reference at `/api/docs`, and Better Auth's upstream documentation. It follows the API app's discovery convention: endpoint details stay in their owning specifications, and local documentation links use the current request origin. No additional hostname configuration is needed.

`src/app/documentation.ts` owns the paths shared by registration and discovery. `LlmsApi` and `LlmsLive` live under `src/features/llms/`; the handler records the `llms.get` span. `HttpLive` uses Effect's native OpenAPI and Scalar layers with default font downloads disabled. The Worker routes `/api/*` and `/llms.txt` ahead of static assets, matching the API app.

The generated OpenAPI document describes `AppApi`; Better Auth's independently dispatched endpoints are documented through the separate upstream links. Discovery, OpenAPI, and Scalar do not require a session. Tests in `tests/` verify anonymous access, text content type, current-origin links, the generated contract, bundled Scalar HTML, and continued documentation access when session lookup fails.

`bun test apps/auth` provisions the real Worker and D1 in local emulation, checks healthz, anonymous sessions, session-cookie forwarding, protected user responses, sign-out revocation, public browser assets, and route boundaries, then destroys the test resources. Its stack and stage are separate from development state. A test-only `ConfigProvider.fromUnknown` supplies synthetic GitHub credentials, so local tests do not require real OAuth secrets or contact GitHub. The provider tests check production callback construction, cancellation, rejection of untrusted redirects, and invalid proxy profiles; a real GitHub login still requires completing the browser authorization flow.

`PrivateApi` applies the tutorial’s `Authentication` middleware to `/api/me`. Each request reads its own session and supplies `CurrentUser` to the handler. The response includes only `id`, `name`, and `email`. Missing sessions return `401 Unauthorized`; session lookup errors or defects return `503 AuthenticationUnavailable` without internal diagnostics. Public healthz and Better Auth routes remain outside this middleware. Focused in-memory HTTP tests verify both failure paths and continued public health access.

The form and actions follow the tutorial. Page titles use the reusable app name, source imports use the template's aliases, and form values pass through `Schema` to meet lint requirements. The tutorial's required DOM assertions and rejected-promise handlers have documented, file-local lint exceptions; no global lint rules change.

## Deployment

Deploy with the same four configuration names used locally. The production origin and proxy secret are shared across trusted participants; database and Alchemy signing-secret identities remain stage-specific. A single `.env` can supply the shared configuration for both local development and deployment. CI can provide those names through its deployment environment instead.

```sh
bun run deploy:auth
```

If using a custom domain, attach a hostname you own through the Worker's `domain` property; otherwise use its `workers.dev` address. Update the canonical production origin and the existing GitHub application's callback together when changing that address.

This command rebuilds the browser assets and selects the auth stack's `prod` stage, matching the template's production-stage name. Alchemy provisions separate database and signing-secret identities for this stage. Preserve `.alchemy/` across redeployments; this stack currently uses local state.

The Worker's physical name is `${Project.stackName}-auth-${stage}`. `Stage.pipe(Effect.map(...), Output.fromEffect)` resolves it during deployment without requiring the deployment-only `Stage` service during Worker startup. Local development stays on Alchemy's local emulator; it does not create a cloud Worker unless that stage is deployed explicitly.

After deployment, verify `GET /api/healthz` returns 200 and anonymous `GET /api/me` returns 401. Test email/password and GitHub sign-in in the browser, then confirm sign-out blocks the protected request. Redeploy without changing stack state or signing identity and confirm an existing signed-in session still works. Cloud verification must run against the selected deployment; local checks do not establish deployment success.

Based on [Alchemy's Better Auth guide, Part 1](https://alchemy.run/better-auth/tutorial/part-1/), [Part 2](https://alchemy.run/better-auth/tutorial/part-2/), [Part 3](https://alchemy.run/better-auth/tutorial/part-3/), [Part 4](https://alchemy.run/better-auth/tutorial/part-4/), [Part 5](https://alchemy.run/better-auth/tutorial/part-5/), and [Part 6](https://alchemy.run/better-auth/tutorial/part-6/).

The dynamic URL configuration and native OAuth proxy follow [Better Auth’s OAuth Proxy guide](https://better-auth.com/docs/plugins/oauth-proxy).
