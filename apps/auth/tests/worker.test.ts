import { expect } from "bun:test";
import * as Alchemy from "alchemy";
import * as Cloudflare from "alchemy/Cloudflare";
import * as Test from "alchemy/Test/Bun";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import AuthWorkerLive from "@auth/app/worker";
import { AuthWorker } from "@auth/app/worker-resource";
import { AuthDb } from "@auth/platform/database";
import { testMode } from "@test/config";

/**
 * Rejects cloud-mode overrides before any resource hooks are registered.
 */
const dev = Effect.runSync(testMode(true).parse(ConfigProvider.fromEnv()));

/**
 * Runs the real auth Worker and D1 simulator with automatic scoped teardown.
 */
const { test, beforeAll, afterAll, deploy, destroy } = Test.make({
  dev,
  providers: Cloudflare.providers(),
  stage: "test-auth-u1",
  state: Alchemy.localState(),
});

/**
 * Reads the native migrated schema at deploy time, before the first HTTP request.
 * The Worker output dependency orders this read after BetterAuth.Migrate; this
 * proves bootstrap does not depend on an incoming session request.
 */
const InspectSchema = Alchemy.Action(
  "InspectAuthSchema",
  Effect.gen(function* inspectSchema() {
    const database = yield* Cloudflare.D1.QueryDatabase(yield* AuthDb);

    return (_input: { workerUrl: string | undefined }) =>
      database
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
        .all<{ name: string }>();
  }).pipe(Effect.provide(Cloudflare.D1.QueryDatabaseLocal)),
);

/**
 * Provisions native migrations and a schema inspection in an isolated local stack.
 */
const TestStack = Alchemy.Stack(
  "cloudflare-monorepo-template-auth-tests",
  {
    providers: Cloudflare.providers(),
    state: Alchemy.localState(),
  },
  Effect.gen(function* provisionAuthTestStack() {
    const worker = yield* AuthWorker;
    const schema = yield* InspectSchema("SchemaBeforeRequests", { workerUrl: worker.url });

    return { schema, url: worker.url };
  }).pipe(Effect.provide(AuthWorkerLive)),
);

/**
 * Waits for native anonymous-session readiness after deployment and schema inspection.
 */
const stack = beforeAll(
  Effect.gen(function* prepareAuthWorker() {
    const output = yield* deploy(TestStack);
    yield* Test.getWhenReady(`${output.url}/api/auth/get-session`, { times: 5 });

    return output;
  }),
);

afterAll(destroy(TestStack));

test(
  "native migrations create auth tables before requests",
  Effect.gen(function* verifySchema() {
    const output = yield* stack;
    const names = output.schema.results.map((row) => row.name);
    for (const name of ["account", "session", "user", "verification"]) {
      expect(names).toContain(name);
    }
  }),
);

test(
  "standard anonymous session endpoint returns null",
  Effect.gen(function* verifySession() {
    const output = yield* stack;
    const response = yield* HttpClient.get(`${output.url}/api/auth/get-session`);
    expect(response.status).toBe(200);
    expect(yield* response.json).toBeNull();
  }),
);

test(
  "unsupported paths and unselected providers expose no write endpoint",
  Effect.gen(function* verifyIsolation() {
    const output = yield* stack;
    const seed = yield* HttpClient.post(`${output.url}/test/seed`);
    expect(seed.status).toBe(404);

    const signUp = yield* HttpClient.execute(
      HttpClientRequest.post(`${output.url}/api/auth/sign-up/email`).pipe(
        HttpClientRequest.setHeader("origin", new URL(`${output.url}`).origin),
        HttpClientRequest.bodyJsonUnsafe({
          email: "no-provider@example.com",
          name: "No provider",
          password: "not-enabled-password",
        }),
      ),
    );
    expect(signUp.status).toBe(400);
    expect(yield* signUp.json).toMatchObject({ code: "EMAIL_PASSWORD_SIGN_UP_DISABLED" });
  }),
);
