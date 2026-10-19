import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Etag from "effect/http/Etag";
import * as HttpApiBuilder from "effect/http-api/HttpApiBuilder";
import { AppApi } from "@auth/app/api";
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
 * Builds the application API independently of Better Auth's HTTP endpoints.
 * The Worker dispatches auth requests before entering this router.
 *
 * @see https://alchemy.run/better-auth/tutorial/part-2/#implement-the-endpoint
 * @see {@link HttpPlatformStub} for the pinned-version platform adaptation.
 */
export const HttpLive = HttpApiBuilder.layer(AppApi).pipe(
  Layer.provide(PublicLive),
  Layer.provide([Etag.layer, HttpPlatformStub, Path.layer]),
);
