import * as Schema from "effect/Schema";
import * as HttpApi from "effect/http-api/HttpApi";
import * as HttpApiEndpoint from "effect/http-api/HttpApiEndpoint";
import * as HttpApiGroup from "effect/http-api/HttpApiGroup";

/**
 * Declares application endpoints that do not require an authenticated session.
 * Healthz reports Worker liveness without querying auth storage.
 *
 * @see https://alchemy.run/better-auth/tutorial/part-2/#describe-a-health-endpoint
 */
export class PublicApi extends HttpApiGroup.make("public").add(
  HttpApiEndpoint.get("healthz", "/api/healthz", {
    success: Schema.Struct({ ok: Schema.Boolean }),
  }),
) {}

/**
 * Composes application endpoints alongside Better Auth's independently owned API.
 */
export class AppApi extends HttpApi.make("app").add(PublicApi) {}
