import * as Cloudflare from "alchemy/Cloudflare";
import * as Output from "alchemy/Output";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";
import { authenticationLayer } from "@auth-client/effect/middleware";
import { remoteSessionsFromFetcher } from "@auth-client/cloudflare";

/**
 * Validates the native service-binding capability in Alchemy's untyped environment.
 */
const ServiceFetcher = Schema.declare<Parameters<typeof Cloudflare.fromCloudflareFetcher>[0]>(
  (value): value is Parameters<typeof Cloudflare.fromCloudflareFetcher>[0] =>
    Predicate.isObject(value) &&
    Predicate.hasProperty(value, "fetch") &&
    Predicate.isFunction(value.fetch) &&
    Predicate.hasProperty(value, "connect") &&
    Predicate.isFunction(value.connect),
);

/**
 * Resolves the auth resource only while planning or deploying infrastructure.
 * The runtime guard removes the dynamic server import from deployed API code;
 * scalar output bindings below carry only routing metadata into the consumer.
 *
 * @see https://github.com/alchemy-run/alchemy/blob/v2.0.0-beta.81/alchemy/src/Output.ts
 */
const authResource = Effect.gen(function* resolveAuthResource() {
  if (globalThis.__ALCHEMY_RUNTIME__ === true) {
    return yield* Effect.die("Auth resources are available only during deployment.");
  }

  const { default: worker } = yield* Effect.promise(() => import("@auth/app/worker"));

  return yield* worker;
});

/**
 * Registers the auth Worker service binding and exposes opt-in authentication.
 * Only logical ID and public URL cross into the API, never a whole resource
 * Output containing auth configuration, D1 bindings, or signing-secret outputs.
 *
 * The native FetchBinding registers the service binding during construction.
 * Its beta.81 client closes over a Worker resource; retaining that resource as
 * a runtime Output would serialize excessive authority. At request time the
 * raw binding therefore uses Alchemy's supported fromCloudflareFetcher and
 * toHttpClient bridge, rather than a custom fetch adapter. Bind the URL Output
 * directly during construction so the planner sees its resource dependency;
 * wrapping resource acquisition in fromEffect hides that dependency. Runtime
 * code reads only the resulting scalar values from WorkerEnvironment.
 *
 * @returns A request layer providing Authentication and RemoteSessions.
 * @see https://alchemy.run/cloudflare/apis/effect-http-api/
 * @see https://github.com/alchemy-run/alchemy/blob/v2.0.0-beta.81/alchemy/src/Cloudflare/Workers/Fetch.ts
 */
export const makeApiAuthenticationLayer = Effect.gen(function* makeApiAuthenticationLayer() {
  if (globalThis.__ALCHEMY_RUNTIME__ !== true) {
    const worker = yield* authResource;
    yield* (yield* Cloudflare.Workers.Fetch)(worker);
    yield* Output.named(Output.literal(worker.LogicalId), "AuthServiceBindingName");
    yield* Output.named(worker.url, "AuthServiceOrigin");
  }

  const env = yield* Cloudflare.Workers.WorkerEnvironment;

  return Layer.unwrap(
    Effect.gen(function* makeRequestAuthentication() {
      const name = yield* Schema.decodeUnknownEffect(Schema.String)(
        env.AuthServiceBindingName,
      ).pipe(Effect.orDie);
      const baseURL = yield* Schema.decodeUnknownEffect(Schema.String)(env.AuthServiceOrigin).pipe(
        Effect.orDie,
      );

      const binding = yield* Schema.decodeUnknownEffect(ServiceFetcher)(env[name]).pipe(
        Effect.orDie,
      );
      const sessions = remoteSessionsFromFetcher(Cloudflare.fromCloudflareFetcher(binding), {
        baseURL,
      });

      return authenticationLayer.pipe(Layer.provideMerge(sessions));
    }),
  );
}).pipe(Effect.provide(Cloudflare.Workers.FetchBinding));
