import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Etag from "effect/http/Etag";
import * as HttpPlatform from "effect/http/HttpPlatform";
import * as HttpRouter from "effect/http/HttpRouter";
import { makeHttpLayer } from "@api/app/http";
import { DocumentationPaths } from "@api/app/documentation";

/**
 * Supplies the JSON-only platform stub used by Alchemy's HTTP API guide.
 * This JSON API does not use Effect filesystem response helpers; Cloudflare assets
 * remain available through the Worker assets binding.
 * Alchemy 2.0.0-beta.85 exports this stub only inside `Http.Platform`, which also
 * provides a no-op FileSystem, and Effect 4.1.2's `HttpPlatform.layer` requires a
 * FileSystem. Neither fits this Worker without adding a filesystem, so the stub
 * stays local; its fields match the stub in Alchemy's `Http.ts`.
 *
 * @see https://alchemy.run/cloudflare/apis/effect-http-api/#3c-return-fetch
 * @see https://github.com/alchemy-run/alchemy/blob/v2.0.0-beta.85/packages/alchemy/src/Http.ts
 */
export const HttpPlatformStub = Layer.succeed(HttpPlatform.HttpPlatform, {
  compression: {
    algorithms: new Set<HttpPlatform.CompressionAlgorithm>(),
    compressResponse: (response) => Effect.succeed(response),
  },
  fileResponse: () => Effect.die("HttpPlatform.fileResponse not supported"),
  fileWebResponse: () => Effect.die("HttpPlatform.fileWebResponse not supported"),
  platform: "web",
});

/**
 * Declares the API as an Alchemy Effect-native Worker.
 * Construction creates handler layers; Alchemy supplies platform services when
 * building the HTTP effect, matching its installed StateStore implementation. Request
 * work remains inside endpoint handlers. Alchemy owns the Cloudflare fetch adapter.
 *
 * Cloudflare.Telemetry forwards Effect spans into native Workers traces. Alchemy
 * enables Worker logs by default; the telemetry layer enables traces and requires
 * a compatibility date at or after 2026-07-28.
 *
 * @see https://alchemy.run/cloudflare/observability/workers-tracing/
 * @see https://alchemy.run/cloudflare/apis/effect-http-api/#3-build-the-worker
 */
export default Cloudflare.Worker(
  "Api",
  {
    assets: { directory: "./dist", runWorkerFirst: ["/api/*", DocumentationPaths.llms] },
    // The workerd 1.20261026.1 runtime shipped with Alchemy 2.0.0-beta.85 supports compatibility dates through 2026-10-26.
    compatibility: { date: "2026-10-26" },
    main: import.meta.url,
  },
  Effect.sync(() => ({
    fetch: HttpRouter.toHttpEffect(
      makeHttpLayer().pipe(Layer.provide([Etag.layer, HttpPlatformStub, Path.layer])),
    ),
  })).pipe(Effect.provide(Cloudflare.Telemetry())),
);
