import { expect } from "bun:test";
import * as Alchemy from "alchemy";
import * as Cloudflare from "alchemy/Cloudflare";
import * as Test from "alchemy/Test/Bun";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as HttpClient from "effect/http/HttpClient";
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
 * Isolates test resources from the auth application's persistent development state.
 */
const TestStack = Alchemy.Stack(
  "cloudflare-monorepo-template-auth-tests",
  { providers: Cloudflare.providers(), state: Alchemy.localState() },
  Effect.gen(function* provisionAuthTestStack() {
    const api = yield* AuthApi;

    return { url: api.url };
  }),
);

/**
 * Waits for Worker startup after provisioning the auth database and service.
 */
const stack = beforeAll(
  Effect.gen(function* prepareAuthWorker() {
    const outputs = yield* deploy(TestStack);
    const url = yield* Schema.decodeUnknownEffect(Schema.String)(outputs.url);
    yield* Test.getWhenReady(url);

    return { url };
  }),
);

afterAll(destroy(TestStack));

test(
  "auth Worker starts with its D1-backed service and returns Ready",
  Effect.gen(function* verifyAuthWorker() {
    const outputs = yield* stack;
    const response = yield* HttpClient.get(outputs.url);
    expect(response.status).toBe(200);
    expect(yield* response.text).toBe("Ready");
  }),
);
