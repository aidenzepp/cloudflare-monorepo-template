/* oxlint-disable unicorn/throw-new-error -- Schema.TaggedError is a schema class factory. */
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import { Cookies, HttpEffect, HttpServerRequest, HttpServerResponse } from "effect/http";
import { HttpApiMiddleware } from "effect/http-api";
import { CurrentPrincipal } from "@auth-client/effect/principal";
import { AuthServiceUnavailable, RemoteSessions } from "@auth-client/effect/sessions";

/**
 * The caller-visible failure for a missing or invalid session.
 */
export class Unauthenticated extends Schema.TaggedError<Unauthenticated>()(
  "Unauthenticated",
  { message: Schema.Literal("Authentication is required.") },
  { httpApiStatus: 401 },
) {}

/**
 * The opt-in HTTP API boundary that supplies a validated request identity.
 * Public endpoints omit this middleware and require no authentication services.
 */
export class Authentication extends HttpApiMiddleware.Service<
  Authentication,
  { provides: CurrentPrincipal }
>()("@template/auth/Authentication", { error: [Unauthenticated, AuthServiceUnavailable] }) {}

/**
 * Registers cookie updates on the native request response pipeline.
 * HttpApi serializes typed failures outside the middleware, so mapping only the
 * successful response would lose clearing and renewal cookies on error responses.
 * Native Cookies preserves independent Better Auth cookie names and attributes;
 * its name-keyed model does not support same-name cookies on different paths.
 *
 * @param setCookie - The separate response cookie headers from this lookup.
 * @returns A request-scoped registration applied even after typed handler failure.
 * @see https://alchemy.run/better-auth/guides/http-api-middleware/
 * @see https://github.com/Effect-TS/effect/blob/effect%404.0.1/packages/effect/src/http/HttpEffect.ts
 */
const relayCookies = (setCookie: readonly string[]) =>
  HttpEffect.appendPreResponseHandler((_request, response) =>
    Effect.succeed(
      HttpServerResponse.mergeCookies(response, Cookies.fromSetCookie([...setCookie])),
    ),
  );

/**
 * Validates each request remotely and provides its principal only downstream.
 * The shared layer captures transport, never a request, session, or cookie jar.
 * Response hooks carry cookie updates through success, anonymous, unavailable,
 * and downstream typed-error responses without exposing cookies in error JSON.
 *
 * @see https://alchemy.run/better-auth/guides/http-api-middleware/
 */
export const authenticationLayer = Layer.effect(
  Authentication,
  Effect.gen(function* makeAuthentication() {
    const sessions = yield* RemoteSessions;

    return Authentication.of(
      Effect.fn("auth.authenticate")(function* authenticate(httpEffect) {
        const request = yield* HttpServerRequest.HttpServerRequest;
        const result = yield* sessions
          .lookup(request.headers)
          .pipe(
            Effect.catchTag("AuthServiceUnavailable", (error) =>
              relayCookies(error.setCookie).pipe(Effect.andThen(Effect.fail(error))),
            ),
          );
        yield* relayCookies(result.setCookie);
        if (result.principal === null) {
          return yield* new Unauthenticated({ message: "Authentication is required." });
        }

        return yield* Effect.provideService(httpEffect, CurrentPrincipal, result.principal);
      }),
    );
  }),
);
