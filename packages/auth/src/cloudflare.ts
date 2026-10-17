import * as Cloudflare from "alchemy/Cloudflare";
import * as Output from "alchemy/Output";
import * as Effect from "effect/Effect";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";
import * as Layer from "effect/Layer";
import * as HttpClient from "effect/http/HttpClient";
import { authenticationLayer } from "@auth-client/effect/middleware";
import { remoteSessionsLayer } from "@auth-client/effect/sessions";

/**
 * Connects a native Effect server-shaped fetcher to remote session validation.
 * This bridge is for server-shaped bindings; an existing Effect HTTP client
 * should provide remoteSessionsLayer directly without conversion. Raw Cloudflare
 * Fetchers can first use Alchemy's fromCloudflareFetcher adapter.
 *
 * @param fetcher - The native Effect fetch capability accepted by Alchemy's bridge.
 * @param options - The public origin used for Better Auth session requests.
 * @param options.baseURL - The canonical auth origin, independent of binding routing.
 * @returns A session service without database or signing-secret dependencies.
 * @see https://alchemy.run/cloudflare/apis/effect-http-api/
 */
export const remoteSessionsFromFetcher = (
  fetcher: Parameters<typeof Cloudflare.toHttpClient>[0],
  options: { readonly baseURL: string },
) =>
  remoteSessionsLayer(options).pipe(
    Layer.provide(Layer.succeed(HttpClient.HttpClient, Cloudflare.toHttpClient(fetcher))),
  );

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
 * @param worker - The native Worker identifier supplied by stack composition.
 * @returns A request layer providing Authentication and RemoteSessions.
 * @see https://alchemy.run/cloudflare/apis/effect-http-api/
 * @see https://github.com/alchemy-run/alchemy/blob/v2.0.0-beta.81/alchemy/src/Cloudflare/Workers/Fetch.ts
 */
export const authenticationForWorker = Effect.fnUntraced(function* authenticationForWorker<E, R>(
  worker: Effect.Effect<Cloudflare.Workers.Worker, E, R>,
) {
  if (globalThis.__ALCHEMY_RUNTIME__ !== true) {
    const resource = yield* worker;
    yield* (yield* Cloudflare.Workers.Fetch)(resource);
    yield* Output.named(Output.literal(resource.LogicalId), "AuthServiceBindingName");
    yield* Output.named(resource.url, "AuthServiceOrigin");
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
}, Effect.provide(Cloudflare.Workers.FetchBinding));
