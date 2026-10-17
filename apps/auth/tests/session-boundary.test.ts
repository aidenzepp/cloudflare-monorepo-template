import { expect } from "bun:test";
import { readFile } from "node:fs/promises";
import { assertBindingIsolation } from "@auth-client/../tests/binding-isolation.test";
import { createAuthClient } from "@auth-client/client";
import * as Alchemy from "alchemy";
import * as Cloudflare from "alchemy/Cloudflare";
import * as Test from "alchemy/Test/Bun";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as ConfigProvider from "effect/ConfigProvider";
import * as HttpClient from "effect/http/HttpClient";
import * as Cookies from "effect/http/Cookies";
import { sessionStack } from "@auth/../tests/fixtures/auth-worker";
import { testMode } from "@test/config";

/**
 * Refuses cloud mode before provisioning the isolated local test stack.
 */
const dev = Effect.runSync(testMode(true).parse(ConfigProvider.fromEnv()));

/**
 * Owns workerd, native migration actions, and cleanup for the two-Worker witness.
 */
const { test, beforeAll, afterAll, deploy, destroy } = Test.make({
  dev,
  providers: Cloudflare.providers(),
  stage: "test-auth-u6",
  state: Alchemy.localState(),
});

/**
 * Deploys both Workers and waits for consumer authentication to become available.
 */
const output = beforeAll(
  Effect.gen(function* setup() {
    const result = yield* deploy(sessionStack);
    const consumerMetadata = yield* Effect.promise(() =>
      readFile(
        ".alchemy/state/template-auth-session-boundary/test-auth-u6/SessionConsumer.json",
        "utf-8",
      ),
    );
    const authMetadata = yield* Effect.promise(() =>
      readFile(".alchemy/state/template-auth-session-boundary/test-auth-u6/Auth.json", "utf-8"),
    );
    const bundleMap = yield* Effect.promise(() =>
      readFile(".alchemy/bundles/SessionConsumer/consumer-worker.js.map", "utf-8"),
    );
    assertBindingIsolation(consumerMetadata, authMetadata, bundleMap);
    yield* Test.getWhenReady(`${result.consumerUrl}/identity`, { times: 5 });

    return result;
  }),
);

afterAll(destroy(sessionStack));

test(
  "production binding validates distinct real sessions and denies missing, expired, revoked and tampered tokens",
  Effect.gen(function* proveSessions() {
    const stack = yield* output;
    for (const id of ["alice", "bob"]) {
      const response = yield* HttpClient.get(`${stack.consumerUrl}/identity`, {
        headers: { cookie: stack.cookies[id] },
      });
      expect(response.status).toBe(200);
      expect(yield* response.json).toMatchObject({ sessionId: `session-${id}`, userId: id });
    }
    for (const cookie of [
      undefined,
      stack.cookies.expired,
      stack.cookies.revoked,
      `${stack.cookies.alice}tampered`,
    ]) {
      const response = yield* HttpClient.get(`${stack.consumerUrl}/identity`, {
        headers: cookie === undefined ? {} : { cookie },
      });
      expect(response.status).toBe(401);
    }
  }),
);

test(
  "browser SDK uses the native discovered auth origin",
  Effect.gen(function* proveSdk() {
    const stack = yield* output;
    const sdk = createAuthClient({
      baseURL: Schema.decodeUnknownSync(Schema.String)(stack.authUrl),
    });
    const anonymous = yield* Effect.promise(() => sdk.getSession());
    expect(anonymous.error).toBeNull();
    expect(anonymous.data).toBeNull();

    const alice = yield* Effect.promise(() =>
      sdk.getSession({ fetchOptions: { headers: { cookie: stack.cookies.alice } } }),
    );
    expect(alice.error).toBeNull();
    expect(alice.data?.user.id).toBe("alice");
  }),
);

test(
  "parallel real requests retain request-local principals",
  Effect.gen(function* proveConcurrentIdentity() {
    const stack = yield* output;
    const ids = Array.from({ length: 12 }, (_, index) => (index % 2 === 0 ? "alice" : "bob"));
    const results = yield* Effect.all(
      ids.map((id) =>
        HttpClient.get(`${stack.consumerUrl}/identity`, {
          headers: { cookie: stack.cookies[id] },
        }).pipe(Effect.flatMap((response) => response.json)),
      ),
      { concurrency: "unbounded" },
    );
    for (let index = 0; index < ids.length; index += 1) {
      expect(results[index]).toMatchObject({ userId: ids[index] });
    }
  }),
);

test(
  "native renewal and clearing cookies survive final success and typed-error responses",
  Effect.gen(function* proveCookieRelay() {
    const stack = yield* output;
    for (const [path, status] of [
      ["/forbidden", 403],
      ["/identity", 200],
    ] as const) {
      const response = yield* HttpClient.get(`${stack.consumerUrl}${path}`, {
        headers: { cookie: stack.cookies[path === "/forbidden" ? "renew-error" : "renew"] },
      });
      expect(response.status).toBe(status);

      const { cookies } = response.cookies;
      expect(cookies["template-auth-test-auth-u6.session_token"]?.value).toContain("token-renew");
      expect(cookies["template-auth-test-auth-u6.session_token"]?.options?.httpOnly).toBe(true);
    }
    const expired = yield* HttpClient.get(`${stack.consumerUrl}/identity`, {
      headers: { cookie: stack.cookies.expired },
    });
    expect(expired.status).toBe(401);
    expect(Cookies.toSetCookieHeaders(expired.cookies).join("\n")).toContain("Max-Age=0");
  }),
);

test(
  "real remote status and malformed responses become 503, never anonymous 401",
  Effect.gen(function* proveRemoteFailures() {
    const stack = yield* output;
    for (const [path, reason] of [
      ["/offline", "Status"],
      ["/malformed", "Decode"],
    ] as const) {
      const response = yield* HttpClient.get(`${stack.consumerUrl}${path}`);
      expect(response.status).toBe(503);
      expect(yield* response.json).toMatchObject({
        message: "Authentication service is unavailable.",
        reason,
      });
    }
  }),
);

test(
  "the native self origin accepts SDK sign-out and the revoked session is denied",
  Effect.gen(function* proveRevocation() {
    const stack = yield* output;
    const baseURL = Schema.decodeUnknownSync(Schema.String)(stack.authUrl);
    const sdk = createAuthClient({ baseURL });
    const result = yield* Effect.promise(() =>
      sdk.signOut({
        fetchOptions: { headers: { cookie: stack.cookies.signout, origin: baseURL } },
      }),
    );
    expect(result.error).toBeNull();

    const response = yield* HttpClient.get(`${stack.consumerUrl}/identity`, {
      headers: { cookie: stack.cookies.signout },
    });
    expect(response.status).toBe(401);
  }),
);
