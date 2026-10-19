import { expect } from "bun:test";
import * as Alchemy from "alchemy";
import * as Cloudflare from "alchemy/Cloudflare";
import * as Test from "alchemy/Test/Bun";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Cookies from "effect/http/Cookies";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpBody from "effect/http/HttpBody";
import * as HttpClient from "effect/http/HttpClient";
import * as OpenApi from "effect/http-api/OpenApi";
import { AppApi } from "@auth/app/api";
import AuthApi from "@auth/app/worker";
import { testMode } from "@test/config";

/**
 * Rejects cloud-mode overrides before registering resource lifecycle hooks.
 */
const dev = Effect.runSync(testMode(true).parse(ConfigProvider.fromEnv()));

/**
 * Runs the auth Worker and its D1 migrations in local emulation only.
 */
const { test, beforeAll, afterAll, deploy, destroy } = Test.make({
  dev,
  providers: Cloudflare.providers(),
  stage: "test-local",
  state: Alchemy.localState(),
});

/**
 * Isolates test resources and uses synthetic OAuth credentials for local tests.
 * No test exchanges an authorization code or contacts GitHub.
 */
const TestStack = Alchemy.Stack(
  "cloudflare-monorepo-template-auth-tests",
  { providers: Cloudflare.providers(), state: Alchemy.localState() },
  Effect.gen(function* provisionAuthTestStack() {
    const api = yield* AuthApi;

    return { url: api.url };
  }).pipe(
    Effect.provideService(
      ConfigProvider.ConfigProvider,
      ConfigProvider.fromUnknown({
        BETTER_AUTH_OAUTH_PROXY_SECRET: "local-test-proxy-secret-32-characters-minimum",
        BETTER_AUTH_PRODUCTION_URL: "https://auth.example.test",
        GITHUB_CLIENT_ID: "local-test-github-client-id",
        GITHUB_CLIENT_SECRET: "local-test-github-client-secret",
      }),
    ),
  ),
);

/**
 * Waits for Worker startup after provisioning the auth database and service.
 */
const stack = beforeAll(
  Effect.gen(function* prepareAuthWorker() {
    const outputs = yield* deploy(TestStack);
    const url = yield* Schema.decodeUnknownEffect(Schema.String)(outputs.url);
    yield* Test.getWhenReady(`${url}/api/healthz`);

    return { url };
  }),
);

afterAll(destroy(TestStack));

test(
  "public discovery links to application and Better Auth references on the current origin",
  Effect.gen(function* verifyDiscovery() {
    const outputs = yield* stack;
    const response = yield* HttpClient.get(`${outputs.url}/llms.txt`);
    expect(response.status).toBe(200);
    expect(response.headers["content-type"]).toContain("text/plain");

    const markdown = yield* response.text;
    expect(markdown).toContain("# Auth");
    expect(markdown).toContain(`[OpenAPI JSON](${outputs.url}/api/openapi.json)`);
    expect(markdown).toContain(`[Interactive API reference](${outputs.url}/api/docs)`);
    expect(markdown).toContain("https://better-auth.com/docs/concepts/api");
    expect(markdown).toContain("Better Auth endpoints are documented separately");
    expect(markdown).not.toContain("https://auth.example.test");
    expect(markdown).not.toContain("/api/healthz");
    expect(markdown).not.toContain("/api/me");
    expect(markdown).not.toContain("local-test-github-client-secret");
    expect(markdown).not.toContain("local-test-proxy-secret-32-characters-minimum");
  }),
);

test(
  "public OpenAPI route exposes the application contract independently of Better Auth",
  Effect.gen(function* verifyOpenApi() {
    const outputs = yield* stack;
    const response = yield* HttpClient.get(`${outputs.url}/api/openapi.json`);
    expect(response.status).toBe(200);
    expect(response.headers["content-type"]).toContain("application/json");
    expect(yield* response.text).toBe(JSON.stringify(OpenApi.fromApi(AppApi)));
  }),
);

test(
  "public Scalar reference embeds the application contract and bundled script",
  Effect.gen(function* verifyScalar() {
    const outputs = yield* stack;
    const response = yield* HttpClient.get(`${outputs.url}/api/docs`);
    expect(response.status).toBe(200);
    expect(response.headers["content-type"]).toContain("text/html");

    const html = yield* response.text;
    expect(html).toContain("Scalar.createApiReference");
    expect(html).toContain("/api/healthz");
    expect(html).toContain("/api/me");
    expect(/<script[^>]+src=/u.test(html)).toBe(false);
  }),
);

test(
  "public healthz endpoint reports liveness without a session",
  Effect.gen(function* verifyAuthWorker() {
    const outputs = yield* stack;
    const response = yield* HttpClient.get(`${outputs.url}/api/healthz?probe=local`);
    expect(response.status).toBe(200);
    expect(yield* response.json).toEqual({ ok: true });
  }),
);

test(
  "anonymous session requests reach Better Auth with query parameters intact",
  Effect.gen(function* verifyAnonymousSession() {
    const outputs = yield* stack;
    const response = yield* HttpClient.get(
      `${outputs.url}/api/auth/get-session?disableCookieCache=true`,
    );
    expect(response.status).toBe(200);
    expect(yield* response.json).toBeNull();
  }),
);

test(
  "private account endpoint requires a session while public routes stay accessible",
  Effect.gen(function* verifyAnonymousBoundary() {
    const outputs = yield* stack;
    const response = yield* HttpClient.get(`${outputs.url}/api/me`);
    expect(response.status).toBe(401);
    expect(yield* response.json).toEqual({ _tag: "Unauthorized" });

    const health = yield* HttpClient.get(`${outputs.url}/api/healthz`);
    expect(health.status).toBe(200);

    const session = yield* HttpClient.get(`${outputs.url}/api/auth/get-session`);
    expect(session.status).toBe(200);
    expect(yield* session.json).toBeNull();
  }),
);

test(
  "auth POST responses preserve the session cookie for subsequent requests",
  Effect.gen(function* verifySessionCookies() {
    const outputs = yield* stack;
    const response = yield* HttpClient.post(`${outputs.url}/api/auth/sign-up/email`, {
      body: HttpBody.jsonUnsafe({
        email: "route-test@example.com",
        name: "Route Test",
        password: "local-test-password-123",
      }),
      headers: { origin: outputs.url },
    });
    expect(response.status).toBe(200);

    const cookie = Cookies.toCookieHeader(response.cookies);
    expect(cookie).toContain("better-auth.session_token=");

    const session = yield* HttpClient.get(`${outputs.url}/api/auth/get-session`, {
      headers: { cookie },
    });
    expect(session.status).toBe(200);
    expect(yield* session.json).toMatchObject({ user: { email: "route-test@example.com" } });

    const me = yield* HttpClient.get(`${outputs.url}/api/me`, { headers: { cookie } });
    expect(me.status).toBe(200);

    const body = yield* me.json;
    const user = yield* Schema.decodeUnknownEffect(
      Schema.Struct({ email: Schema.String, id: Schema.NonEmptyString, name: Schema.String }),
    )(body);
    expect(body).toEqual({
      email: "route-test@example.com",
      id: user.id,
      name: "Route Test",
    });

    const signedOut = yield* HttpClient.post(`${outputs.url}/api/auth/sign-out`, {
      body: HttpBody.jsonUnsafe({}),
      headers: { cookie, origin: outputs.url },
    });
    expect(signedOut.status).toBe(200);

    const revoked = yield* HttpClient.get(`${outputs.url}/api/me`, { headers: { cookie } });
    expect(revoked.status).toBe(401);
  }),
);

test(
  "auth Worker serves the public sign-in form and browser bundle",
  Effect.gen(function* verifySignInAssets() {
    const outputs = yield* stack;
    const page = yield* HttpClient.get(`${outputs.url}/`);
    expect(page.status).toBe(200);
    expect(page.headers["content-type"]).toContain("text/html");

    const html = yield* page.text;
    expect(html).toContain('id="auth-form"');
    expect(html).toContain('src="/ui.js"');

    const script = yield* HttpClient.get(`${outputs.url}/ui.js`);
    expect(script.status).toBe(200);
    expect(script.headers["content-type"]).toContain("javascript");
    expect(yield* script.text).toContain("sign-up");
  }),
);

test(
  "unknown paths and adjacent auth prefixes return 404",
  Effect.gen(function* verifyRouteBoundaries() {
    const outputs = yield* stack;

    for (const path of [
      "/api/health",
      "/api/missing",
      "/api/authentic/get-session",
      "/api/auth?probe=local",
      "/api/auth/",
    ]) {
      const response = yield* HttpClient.get(`${outputs.url}${path}`);
      expect(response.status).toBe(404);
    }

    const unsupported = yield* HttpClient.post(`${outputs.url}/api/healthz`);
    expect(unsupported.status).toBe(404);
  }),
);

test(
  "GitHub authorization preserves state and handles cancellation without contacting GitHub",
  Effect.gen(function* verifyGitHubAuthorization() {
    const outputs = yield* stack;
    const response = yield* HttpClient.post(`${outputs.url}/api/auth/sign-in/social`, {
      body: HttpBody.jsonUnsafe({ callbackURL: "/", provider: "github" }),
      headers: { origin: outputs.url },
    });
    expect(response.status).toBe(200);

    const body = yield* Schema.decodeUnknownEffect(
      Schema.Struct({ redirect: Schema.Boolean, url: Schema.String }),
    )(yield* response.json);
    const url = new URL(body.url);
    expect(body.redirect).toBe(true);
    expect(url.origin).toBe("https://github.com");
    expect(url.pathname).toBe("/login/oauth/authorize");
    expect(url.searchParams.get("client_id")).toBe("local-test-github-client-id");
    expect(url.searchParams.get("redirect_uri")).toBe(
      "https://auth.example.test/api/auth/callback/github",
    );
    expect(url.searchParams.get("state")).toBeTruthy();
    expect(body.url).not.toContain("local-test-github-client-secret");
    expect(body.url).not.toContain("local-test-proxy-secret-32-characters-minimum");

    const cookie = Cookies.toCookieHeader(response.cookies);
    expect(cookie).not.toBe("");

    const callback = new URL(`${outputs.url}/api/auth/callback/github`);
    callback.searchParams.set("error", "access_denied");
    callback.searchParams.set("state", url.searchParams.get("state") ?? "");

    const cancelled = yield* HttpClient.get(callback.toString(), { headers: { cookie } }).pipe(
      Effect.provideService(FetchHttpClient.RequestInit, { redirect: "manual" }),
    );
    expect(cancelled.status).toBe(302);

    const errorPage = new URL(cancelled.headers.location ?? "", outputs.url);
    expect(errorPage.origin).toBe(outputs.url);
    expect(errorPage.pathname).toBe("/api/auth/error");
    expect(errorPage.searchParams.get("error")).toBe("access_denied");

    const me = yield* HttpClient.get(`${outputs.url}/api/me`, { headers: { cookie } });
    expect(me.status).toBe(401);
  }),
);

test(
  "OAuth proxy rejects untrusted callbacks and invalid profile payloads",
  Effect.gen(function* verifyProxyBoundaries() {
    const outputs = yield* stack;
    const untrusted = yield* HttpClient.post(`${outputs.url}/api/auth/sign-in/social`, {
      body: HttpBody.jsonUnsafe({
        callbackURL: "https://untrusted.example/account",
        provider: "github",
      }),
      headers: { origin: outputs.url },
    });
    expect(untrusted.status).toBe(403);

    const invalid = yield* HttpClient.get(
      `${outputs.url}/api/auth/callback/github/oauth-proxy?callbackURL=/&profile=invalid`,
    ).pipe(Effect.provideService(FetchHttpClient.RequestInit, { redirect: "manual" }));
    expect(invalid.status).toBe(302);

    const errorURL = new URL(invalid.headers.location ?? "", outputs.url);
    expect(errorURL.origin).toBe(outputs.url);
    expect(errorURL.searchParams.get("error")).toBe("invalid_profile");

    const me = yield* HttpClient.get(`${outputs.url}/api/me`);
    expect(me.status).toBe(401);
  }),
);
