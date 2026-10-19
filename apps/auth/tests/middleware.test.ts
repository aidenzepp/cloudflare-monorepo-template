import { expect } from "bun:test";
import { BetterAuthApiError } from "@alchemy.run/better-auth/Errors";
import * as Test from "alchemy/Test/Bun";
import { APIError } from "better-auth";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as HttpRouter from "effect/http/HttpRouter";
import { HttpLive } from "@auth/app/http";
import { Auth } from "@auth/features/auth/auth";

/**
 * Exercises session failure boundaries without provisioning resources.
 */
const { test } = Test.make({ dev: true, providers: Layer.empty });

/**
 * Builds the actual application router with an injected session lookup.
 * Unused Better Auth capabilities fail immediately if accidentally invoked.
 * Filesystem emulation belongs only to this in-memory web adapter.
 *
 * @param lookup Session lookup result or failure to exercise.
 * @returns A scoped application HTTP handler.
 */
const makeFixture = Effect.fnUntraced(function* makeFixture(
  lookup: Effect.Effect<null, BetterAuthApiError>,
) {
  const auth: Auth["Service"] = {
    get Infer() {
      return Effect.runSync(Effect.die(new Error("Unexpected phantom type access")));
    },
    get api() {
      return Effect.runSync(Effect.die(new Error("Unexpected auth API access")));
    },
    auth: Effect.die(new Error("Unexpected raw auth access")),
    fetch: Effect.die(new Error("Unexpected auth route access")),
    getSession: () => lookup,
  };

  return yield* Effect.acquireRelease(
    Effect.sync(() =>
      HttpRouter.toWebHandler(
        HttpLive.pipe(
          Layer.provide(Layer.succeed(Auth, auth)),
          Layer.provide(FileSystem.layerNoop({})),
        ),
        { disableLogger: true },
      ),
    ),
    (app) => Effect.promise(() => app.dispose()),
  );
});

test(
  "documentation stays public during session failures and discovery follows the request origin",
  Effect.gen(function* verifyPublicDocumentation() {
    const app = yield* makeFixture(Effect.die(new Error("Private database diagnostic")));

    for (const origin of ["http://localhost:1337", "https://preview.example.test"]) {
      const discovery = yield* Effect.promise(() => app.handler(new Request(`${origin}/llms.txt`)));
      expect(discovery.status).toBe(200);

      const markdown = yield* Effect.promise(() => discovery.text());
      expect(markdown).toContain(`[OpenAPI JSON](${origin}/api/openapi.json)`);
      expect(markdown).toContain(`[Interactive API reference](${origin}/api/docs)`);
      expect(markdown).not.toContain("Private database diagnostic");

      for (const path of ["/api/openapi.json", "/api/docs"]) {
        const reference = yield* Effect.promise(() => app.handler(new Request(`${origin}${path}`)));
        expect(reference.status).toBe(200);
      }
    }
  }).pipe(Effect.scoped),
);

test(
  "session lookup errors and defects return 503 without private diagnostics",
  Effect.gen(function* verifySessionFailures() {
    const failure = BetterAuthApiError.fromAPIError(
      new APIError("INTERNAL_SERVER_ERROR", { message: "Private database diagnostic" }),
    );

    for (const lookup of [
      Effect.fail(failure),
      Effect.die(new Error("Private database diagnostic")),
    ]) {
      const app = yield* makeFixture(lookup);
      const response = yield* Effect.promise(() =>
        app.handler(new Request("http://localhost/api/me")),
      );
      expect(response.status).toBe(503);
      expect(yield* Effect.promise(() => response.json())).toEqual({
        _tag: "AuthenticationUnavailable",
      });

      const health = yield* Effect.promise(() =>
        app.handler(new Request("http://localhost/api/healthz")),
      );
      expect(health.status).toBe(200);
      expect(yield* Effect.promise(() => health.json())).toEqual({ ok: true });
    }
  }).pipe(Effect.scoped),
);
