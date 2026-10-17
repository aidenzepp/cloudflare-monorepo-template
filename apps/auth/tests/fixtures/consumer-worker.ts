/* oxlint-disable unicorn/throw-new-error -- Fixture errors use native schema classes. */
import * as Cloudflare from "alchemy/Cloudflare";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as Predicate from "effect/Predicate";
import { HttpRouter, HttpServer, HttpServerRequest } from "effect/http";
import { HttpApi, HttpApiBuilder, HttpApiEndpoint, HttpApiGroup } from "effect/http-api";
import { AuthWorker } from "@auth/app/worker-resource";
import { authenticationForWorker, remoteSessionsFromFetcher } from "@auth-client/cloudflare";

import { Principal } from "@auth-client/contracts";
import { Authentication, authenticationLayer } from "@auth-client/effect/middleware";
import { CurrentUser } from "@auth-client/effect/current-user";

/**
 * Exercises error encoding outside the authentication middleware.
 */
class Forbidden extends Schema.TaggedError<Forbidden>()(
  "Forbidden",
  { message: Schema.String },
  { httpApiStatus: 403 },
) {}

/**
 * Provides a real remote Worker returning a non-success session response.
 */
const UnavailableAuth = Cloudflare.Worker("UnavailableAuth", {
  script: 'export default { fetch() { return new Response("unavailable", {status: 503}); } };',
});

/**
 * Provides a real remote Worker returning malformed session JSON.
 */
const MalformedAuth = Cloudflare.Worker("MalformedAuth", {
  script: 'export default { fetch() { return Response.json({session: "invalid"}); } };',
});

/**
 * The isolated consumer exposes only test-owned identity and typed-error routes.
 */
const api = HttpApi.make("session-witness").add(
  HttpApiGroup.make("private")
    .add(
      HttpApiEndpoint.get("identity", "/identity", { success: Principal }),
      HttpApiEndpoint.get("forbidden", "/forbidden", { error: Forbidden }),
    )
    .middleware(Authentication),
);

/**
 * Validates the local fault Workers' native fetch binding before bridging it.
 */
const Fetcher = Schema.declare<Parameters<typeof Cloudflare.fromCloudflareFetcher>[0]>(
  (value): value is Parameters<typeof Cloudflare.fromCloudflareFetcher>[0] =>
    Predicate.isObject(value) &&
    Predicate.hasProperty(value, "fetch") &&
    Predicate.isFunction(value.fetch) &&
    Predicate.hasProperty(value, "connect") &&
    Predicate.isFunction(value.connect),
);

/**
 * Deploys the production binding assembly against the production auth Worker.
 */
export default class SessionConsumer extends Cloudflare.Worker<SessionConsumer>()(
  "SessionConsumer",
  {
    compatibility: { date: "2026-09-25", flags: ["nodejs_compat"] },
    main: import.meta.url,
  },
  Effect.gen(function* constructConsumer() {
    const authentication = yield* authenticationForWorker(AuthWorker);
    const handlers = HttpApiBuilder.group(api, "private", (group) =>
      group
        .handle("identity", () => CurrentUser)
        .handle("forbidden", () =>
          Effect.fail(new Forbidden({ message: "Denied by application policy." })),
        ),
    ).pipe(Layer.provide(authentication));
    if (globalThis.__ALCHEMY_RUNTIME__ !== true) {
      yield* (yield* Cloudflare.Workers.Fetch)(yield* UnavailableAuth);
      yield* (yield* Cloudflare.Workers.Fetch)(yield* MalformedAuth);
    }

    const env = yield* Cloudflare.Workers.WorkerEnvironment;
    const offline = Layer.unwrap(
      Effect.gen(function* offlineLayer() {
        const fetcher = yield* Schema.decodeUnknownEffect(Fetcher)(env.UnavailableAuth).pipe(
          Effect.orDie,
        );

        return remoteSessionsFromFetcher(Cloudflare.fromCloudflareFetcher(fetcher), {
          baseURL: "https://unavailable.example.com",
        });
      }),
    );
    const malformed = Layer.unwrap(
      Effect.gen(function* malformedLayer() {
        const fetcher = yield* Schema.decodeUnknownEffect(Fetcher)(env.MalformedAuth).pipe(
          Effect.orDie,
        );

        return remoteSessionsFromFetcher(Cloudflare.fromCloudflareFetcher(fetcher), {
          baseURL: "https://malformed.example.com",
        });
      }),
    );
    const faultApi = HttpApi.make("fault-witness").add(
      HttpApiGroup.make("fault")
        .add(
          HttpApiEndpoint.get("identity", "/offline", { success: Principal }),
          HttpApiEndpoint.get("malformed", "/malformed", { success: Principal }),
        )
        .middleware(Authentication),
    );
    const faultHandlers = HttpApiBuilder.group(faultApi, "fault", (group) =>
      group.handle("identity", () => CurrentUser).handle("malformed", () => CurrentUser),
    );
    const normal = HttpRouter.toHttpEffect(
      HttpApiBuilder.layer(api).pipe(Layer.provide([handlers, HttpServer.layerServices])),
    );
    const offlineHttp = HttpRouter.toHttpEffect(
      HttpApiBuilder.layer(faultApi).pipe(
        Layer.provide([
          faultHandlers.pipe(Layer.provide(authenticationLayer.pipe(Layer.provide(offline)))),
          HttpServer.layerServices,
        ]),
      ),
    );
    const malformedHttp = HttpRouter.toHttpEffect(
      HttpApiBuilder.layer(faultApi).pipe(
        Layer.provide([
          faultHandlers.pipe(Layer.provide(authenticationLayer.pipe(Layer.provide(malformed)))),
          HttpServer.layerServices,
        ]),
      ),
    );

    return {
      fetch: Effect.gen(function* routeFixtureRequest() {
        const request = yield* HttpServerRequest.HttpServerRequest;
        if (request.url === "/offline") {
          return yield* Effect.flatten(offlineHttp);
        }

        if (request.url === "/malformed") {
          return yield* Effect.flatten(malformedHttp);
        }

        return yield* Effect.flatten(normal);
      }),
    };
  }).pipe(Effect.provide(Cloudflare.Workers.FetchBinding)),
) {}
