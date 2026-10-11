import { expect } from "bun:test";
import * as Alchemy from "alchemy";
import * as Cloudflare from "alchemy/Cloudflare";
import * as Test from "alchemy/Test/Bun";
import * as Effect from "effect/Effect";
import ApiWorker from "@api/app/worker";

/**
 * Generated SDK loaded after generation so the application keeps its pinned dependencies.
 */
const { CloudflareApiClient } = await import(
  new URL("../../generated/forge/sdk/index.ts", import.meta.url).href
);

/**
 * Alchemy's native local harness owns workerd readiness and teardown.
 *
 * @see https://alchemy.run/cloudflare/tutorial/part-3/
 */
const { afterAll, beforeAll, deploy, destroy, test } = Test.make({
  dev: true,
  providers: Cloudflare.providers(),
  stage: "test-forge-local",
  state: Alchemy.localState(),
});

/**
 * The unchanged application Worker hosted in an isolated local stack.
 */
const PreviewStack = Alchemy.Stack(
  "cloudflare-template-forge-preview-tests",
  { providers: Cloudflare.providers(), state: Alchemy.localState() },
  Effect.gen(function* provisionPreview() {
    const worker = yield* ApiWorker;

    return { url: worker.url };
  }),
);

/**
 * The ready local endpoint used by the SDK and CLI verification.
 */
const stack = beforeAll(
  Effect.gen(function* preparePreview() {
    const outputs = yield* deploy(PreviewStack);
    yield* Test.getWhenReady(`${outputs.url}/api/healthz`);

    return outputs;
  }),
);

afterAll(destroy(PreviewStack));

test(
  "generated SDK and CLI call the actual local Worker",
  Effect.gen(function* verifyGeneratedClients() {
    const outputs = yield* stack;
    const client = new CloudflareApiClient({ environment: outputs.url, maxRetries: 0 });
    expect(yield* Effect.tryPromise(() => client.healthz.get())).toEqual({
      ok: true,
      runtime: "cloudflare",
    });
    expect(yield* Effect.tryPromise(() => client.llms.get())).toContain("OpenAPI JSON");

    for (const group of ["healthz", "llms"]) {
      const child = Bun.spawn(
        ["bun", "generated/forge/cli/template.mjs", group, "get", "--base-url", outputs.url],
        { stderr: "pipe", stdout: "pipe" },
      );
      const text = yield* Effect.tryPromise(() => new Response(child.stdout).text());
      const error = yield* Effect.tryPromise(() => new Response(child.stderr).text());
      expect(yield* Effect.tryPromise(() => child.exited), error).toBe(0);
      expect(text).toContain(group === "healthz" ? '"runtime": "cloudflare"' : "OpenAPI JSON");
      console.log(`${group} get:\n${text}`);
    }

    const failed = Bun.spawn(["bun", "generated/forge/cli/template.mjs", "missing", "get"], {
      stderr: "pipe",
      stdout: "pipe",
    });
    const message = yield* Effect.tryPromise(() => new Response(failed.stderr).text());
    expect(yield* Effect.tryPromise(() => failed.exited)).not.toBe(0);
    expect(message).toContain("Unknown command: missing get");
  }),
);
