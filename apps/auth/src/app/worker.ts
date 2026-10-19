import { CloudflareD1 } from "@alchemy.run/better-auth/CloudflareD1";
import * as Cloudflare from "alchemy/Cloudflare";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as HttpRouter from "effect/http/HttpRouter";
import { HttpServerRequest } from "effect/http/HttpServerRequest";
import { AuthConfig } from "@auth/app/config";
import { HttpLive } from "@auth/app/http";
import { Auth } from "@auth/features/auth/auth";
import { AuthDb } from "@auth/platform/database";

/**
 * Hosts the D1-backed Auth service and public application API.
 * Worker initialization builds the router once per isolate. Requests reuse the
 * resulting handler. Auth requests go directly to Better Auth before entering
 * the application router, preserving its public sign-in and session endpoints.
 *
 * @see https://alchemy.run/better-auth/tutorial/part-1/#create-the-worker
 * @see https://alchemy.run/better-auth/tutorial/part-1/#provide-the-database-layer
 * @see https://alchemy.run/better-auth/tutorial/part-2/#build-the-router
 */
export default class AuthApi extends Cloudflare.Worker<AuthApi>()(
  "AuthApi",
  {
    assets: "./apps/auth/public",
    compatibility: { date: "2026-09-25", flags: ["nodejs_compat"] },
    main: import.meta.url,
  },
  Effect.gen(function* initializeAuth() {
    const auth = yield* Auth;
    const fetch = yield* HttpRouter.toHttpEffect(HttpLive);

    return {
      fetch: Effect.gen(function* dispatchRequest() {
        const request = yield* HttpServerRequest;
        const [pathname] = request.url.split("?");

        if (pathname === AuthConfig.basePath || pathname.startsWith(`${AuthConfig.basePath}/`)) {
          return yield* auth.fetch;
        }

        return yield* fetch;
      }),
    };
  }).pipe(
    Effect.provide(Auth.layer.pipe(Layer.provide(CloudflareD1(AuthDb)))),
    Effect.provide(Cloudflare.Telemetry()),
  ),
) {}
