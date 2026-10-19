import { CloudflareD1 } from "@alchemy.run/better-auth/CloudflareD1";
import { Stage } from "alchemy";
import * as Cloudflare from "alchemy/Cloudflare";
import * as Output from "alchemy/Output";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as HttpRouter from "effect/http/HttpRouter";
import { HttpServerRequest } from "effect/http/HttpServerRequest";
import { AuthConfig } from "@auth/app/config";
import { DocumentationPaths } from "@auth/app/documentation";
import { HttpLive } from "@auth/app/http";
import { Auth } from "@auth/features/auth/auth";
import { AuthDb } from "@auth/platform/database";
import { Project } from "@infra/config/project";

/**
 * Hosts the D1-backed Auth service and public application API.
 * Worker initialization builds the router once per isolate. Requests reuse the
 * resulting handler. Physical names include the stage to keep deployments separate.
 * Lift the stage lookup into a deployment Output: the provider can compare the
 * resolved name, and Worker startup does not need the deployment-only Stage service.
 * Auth requests go directly to Better Auth before entering
 * the application router, preserving its public sign-in and session endpoints.
 *
 * @see https://alchemy.run/better-auth/tutorial/part-1/#create-the-worker
 * @see https://alchemy.run/better-auth/tutorial/part-1/#provide-the-database-layer
 * @see https://alchemy.run/better-auth/tutorial/part-2/#build-the-router
 * @see https://alchemy.run/cloudflare/compute/workers/
 * @see https://github.com/alchemy-run/alchemy/blob/v2.0.0-beta.81/packages/alchemy/src/Output.ts
 */
export default class AuthApi extends Cloudflare.Worker<AuthApi>()(
  "AuthApi",
  {
    assets: {
      directory: "./apps/auth/public",
      runWorkerFirst: ["/api/*", DocumentationPaths.llms],
    },
    compatibility: { date: "2026-09-25", flags: ["nodejs_compat"] },
    main: import.meta.url,
    name: Stage.pipe(
      Effect.map((stage) => `${Project.stackName}-auth-${stage}`),
      Output.fromEffect,
    ),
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
