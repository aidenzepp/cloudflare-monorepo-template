import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as HttpPlatform from "effect/http/HttpPlatform";

/**
 * Supplies the JSON-only HTTP platform used by the template's API Worker.
 * Alchemy beta.81's Http.Platform also installs a no-op filesystem; this app
 * retains the Worker's runtime filesystem instead. File response helpers are
 * unsupported, and compression is left to the hosting runtime.
 *
 * @see https://alchemy.run/cloudflare/apis/effect-http-api/#3c-return-fetch
 * @see https://github.com/alchemy-run/alchemy/blob/v2.0.0-beta.81/alchemy/src/Http/Platform.ts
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
