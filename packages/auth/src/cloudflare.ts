import { toHttpClient } from "alchemy/Cloudflare";
import * as Layer from "effect/Layer";
import * as HttpClient from "effect/http/HttpClient";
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
  fetcher: Parameters<typeof toHttpClient>[0],
  options: { readonly baseURL: string },
) =>
  remoteSessionsLayer(options).pipe(
    Layer.provide(Layer.succeed(HttpClient.HttpClient, toHttpClient(fetcher))),
  );
