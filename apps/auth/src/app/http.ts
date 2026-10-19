import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Etag from "effect/http/Etag";
import * as HttpApiBuilder from "effect/http-api/HttpApiBuilder";
import * as HttpApiScalar from "effect/http-api/HttpApiScalar";
import { AppApi } from "@auth/app/api";
import { DocumentationPaths } from "@auth/app/documentation";
import { CurrentUser } from "@auth/features/auth/current-user";
import { Authentication } from "@auth/features/auth/middleware";
import { LlmsLive } from "@auth/features/llms/handlers";
import { HttpPlatformStub } from "@auth/platform/http";

/**
 * Implements public application endpoints without requiring a session.
 *
 * @see https://alchemy.run/better-auth/tutorial/part-2/#implement-the-endpoint
 */
const PublicLive = HttpApiBuilder.group(AppApi, "public", (handlers) =>
  handlers.handle("healthz", () =>
    Effect.succeed({ ok: true }).pipe(Effect.withSpan("healthz.get")),
  ),
);

/**
 * Returns the user supplied by authentication without parsing session cookies.
 */
const PrivateLive = HttpApiBuilder.group(AppApi, "private", (handlers) =>
  handlers.handle("me", () => CurrentUser.pipe(Effect.withSpan("me.get"))),
);

/**
 * Builds the application API independently of Better Auth's HTTP endpoints.
 * The Worker dispatches auth requests before entering this router.
 * Public OpenAPI and bundled Scalar routes describe only the application API.
 *
 * @see https://alchemy.run/better-auth/tutorial/part-2/#implement-the-endpoint
 * @see {@link HttpPlatformStub} for the pinned-version platform adaptation.
 */
export const HttpLive = Layer.mergeAll(
  HttpApiBuilder.layer(AppApi, { openapiPath: DocumentationPaths.openapiJson }).pipe(
    Layer.provide(Layer.mergeAll(PublicLive, PrivateLive, LlmsLive)),
    Layer.provide(Authentication.layer),
  ),
  HttpApiScalar.layer(AppApi, {
    path: DocumentationPaths.docs,
    scalar: { withDefaultFonts: false },
  }),
).pipe(Layer.provide([Etag.layer, HttpPlatformStub, Path.layer]));
