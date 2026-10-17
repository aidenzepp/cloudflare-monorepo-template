import { CloudflareD1 } from "@alchemy.run/better-auth/CloudflareD1";
import * as Cloudflare from "alchemy/Cloudflare";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import { AuthWorker } from "@auth/app/worker-resource";
import { Auth } from "@auth/app/auth";
import { AuthDb } from "@auth/platform/database";

/**
 * Hosts the sole authentication authority through Alchemy's native handler.
 * CloudflareD1 registers the database binding and deploy-time migration dependency;
 * no migration engine runs on incoming requests or ships in the Worker bundle.
 * Worker.URL supplies AUTH_ORIGIN from the deployed or local native URL; the
 * configuration fallback is used only while assembling the migration schema.
 *
 * @see https://alchemy.run/infrastructure-as-effects/runtime/#three-ways-to-declare-a-runtime
 * @see https://alchemy.run/better-auth/tutorial/part-2/
 * @see https://alchemy.run/better-auth/guides/migrations/
 */
export default AuthWorker.make(
  {
    compatibility: { date: "2026-09-25", flags: ["nodejs_compat"] },
    env: { AUTH_ORIGIN: Cloudflare.Worker.URL },
    main: import.meta.url,
  },
  Effect.gen(function* constructAuthWorker() {
    const auth = yield* Auth;

    return {
      fetch: Effect.gen(function* handleAuthRequest() {
        const request = yield* HttpServerRequest.HttpServerRequest;
        const [pathname] = request.url.split("?");

        if (pathname === "/api/auth" || pathname?.startsWith("/api/auth/")) {
          return yield* auth.fetch.pipe(Effect.withSpan("auth.handle"));
        }

        return HttpServerResponse.empty({ status: 404 });
      }),
    };
  }).pipe(
    Effect.provide(Auth.layer.pipe(Layer.provide(CloudflareD1(AuthDb)))),
    Effect.provide(Cloudflare.Telemetry()),
  ),
);
