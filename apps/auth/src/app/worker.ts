import { CloudflareD1 } from "@alchemy.run/better-auth/CloudflareD1";
import * as Cloudflare from "alchemy/Cloudflare";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import { Auth } from "@auth/features/auth/auth";
import { AuthDb } from "@auth/platform/database";

/**
 * Hosts the D1-backed Auth service and returns a readiness response.
 * Auth HTTP endpoints are not mounted yet.
 *
 * @see https://alchemy.run/better-auth/tutorial/part-1/#create-the-worker
 * @see https://alchemy.run/better-auth/tutorial/part-1/#provide-the-database-layer
 */
export default class AuthApi extends Cloudflare.Worker<AuthApi>()(
  "AuthApi",
  {
    compatibility: { date: "2026-09-25", flags: ["nodejs_compat"] },
    main: import.meta.url,
  },
  Effect.gen(function* initializeAuth() {
    yield* Auth;

    return { fetch: Effect.succeed(HttpServerResponse.text("Ready")) };
  }).pipe(Effect.provide(Auth.layer.pipe(Layer.provide(CloudflareD1(AuthDb))))),
) {}
