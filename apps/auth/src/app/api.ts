import * as Schema from "effect/Schema";
import * as HttpApi from "effect/http-api/HttpApi";
import * as HttpApiEndpoint from "effect/http-api/HttpApiEndpoint";
import * as HttpApiGroup from "effect/http-api/HttpApiGroup";
import { User } from "@auth/features/auth/current-user";
import { Authentication } from "@auth/features/auth/middleware";
import { LlmsApi } from "@auth/features/llms/api";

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
 * Requires a session before exposing the current user's application profile.
 */
export class PrivateApi extends HttpApiGroup.make("private")
  .add(HttpApiEndpoint.get("me", "/api/me", { success: User }))
  .middleware(Authentication) {}

/**
 * Composes application endpoints alongside Better Auth's independently owned API.
 */
export class AppApi extends HttpApi.make("app").add(PublicApi).add(PrivateApi).add(LlmsApi) {}
