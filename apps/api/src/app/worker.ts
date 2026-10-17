import * as Cloudflare from "alchemy/Cloudflare";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Etag from "effect/http/Etag";
import * as HttpPlatform from "effect/http/HttpPlatform";
import * as HttpRouter from "effect/http/HttpRouter";
import { makeHttpLayer } from "@api/app/http";
import { AuthWorker } from "@auth/app/worker-resource";
import { authenticationForWorker } from "@auth-client/cloudflare";
import { DocumentationPaths } from "@api/app/documentation";

/**
 * Supplies the JSON-only platform stub used by Alchemy's HTTP API guide.
 * This JSON API does not use Effect filesystem response helpers; Cloudflare assets
 * remain available through the Worker assets binding.
 * Effect 4.0.1 also requires platform and compression fields; these match the
 * stub in Alchemy 2.0.0-beta.81's Cloudflare/StateStore/Api.ts.
 *
 * @see https://alchemy.run/cloudflare/apis/effect-http-api/#3c-return-fetch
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
 * The class form carries typed Worker identifier dependencies in construction;
 * stack composition supplies the authority implementation Layer.
 *
 * @see https://alchemy.run/infrastructure-as-effects/runtime/#three-ways-to-declare-a-runtime
 * @see https://alchemy.run/cloudflare/observability/workers-tracing/
 * @see https://alchemy.run/cloudflare/apis/effect-http-api/#3-build-the-worker
 */
export default class ApiWorker extends Cloudflare.Worker<ApiWorker>()(
  "Api",
  {
    assets: { directory: "./dist", runWorkerFirst: ["/api/*", DocumentationPaths.llms] },
    // The pinned local workerd binary supports compatibility dates through 2026-09-25.
    compatibility: { date: "2026-09-25" },
    main: import.meta.url,
  },
  Effect.gen(function* constructApiWorker() {
    const authentication = yield* authenticationForWorker(AuthWorker);

    return {
      fetch: Effect.flatten(
        HttpRouter.toHttpEffect(
          makeHttpLayer().pipe(
            Layer.provide([Etag.layer, HttpPlatformStub, Path.layer, authentication]),
          ),
        ),
      ),
    };
  }).pipe(Effect.provide(Cloudflare.Telemetry())),
) {}
