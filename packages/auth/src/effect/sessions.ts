/* oxlint-disable unicorn/throw-new-error -- Schema.TaggedError is a schema class factory. */
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import type { Headers, HttpClientError } from "effect/http";
import { Cookies, HttpClient, HttpClientResponse } from "effect/http";
import { AuthenticatedSession, Principal, Session } from "@auth-client/contracts";

/**
 * The safe failure categories exposed by the remote authentication boundary.
 */
const UnavailableReason = Schema.Literals(["Transport", "Status", "Decode", "Identity"]);

/**
 * The session wire shape before its cross-field identity invariant is checked.
 * Its fields come from the public contract so identity and structural failures
 * can be distinguished without maintaining a second response definition.
 */
const SessionStructure = Schema.NullOr(Schema.Struct(AuthenticatedSession.fields));

/**
 * The curated failure returned when authentication cannot be established reliably.
 * Cookie handoff and provider diagnostics use private fields: Schema encoding
 * and ordinary JSON serialization expose only the declared public fields.
 */
export class AuthServiceUnavailable extends Schema.TaggedError<AuthServiceUnavailable>()(
  "AuthServiceUnavailable",
  {
    message: Schema.Literal("Authentication service is unavailable."),
    reason: UnavailableReason,
  },
  { httpApiStatus: 503 },
) {
  readonly #setCookie: readonly string[];
  readonly #diagnosticCause: HttpClientError.HttpClientError | Schema.SchemaError | undefined;

  /**
   * Constructs the public failure while retaining response handoff privately.
   *
   * @param properties - The safe category and optional internal response state.
   * @param properties.reason - The stage that prevented session validation.
   * @param properties.setCookie - Cookie updates to relay to this request's browser.
   * @param properties.cause - Internal diagnostics, never part of the public schema.
   */
  constructor(properties: {
    readonly reason: typeof UnavailableReason.Type;
    readonly setCookie?: readonly string[];
    readonly cause?: HttpClientError.HttpClientError | Schema.SchemaError;
  }) {
    super({ message: "Authentication service is unavailable.", reason: properties.reason });
    this.#setCookie = properties.setCookie ?? [];
    this.#diagnosticCause = properties.cause;
  }

  /**
   * Cookie updates belonging only to the request that produced this failure.
   */
  get setCookie(): readonly string[] {
    return this.#setCookie;
  }

  /**
   * The original provider failure for deliberate internal inspection only.
   * Provider diagnostics may contain credentials and must not be logged raw.
   */
  get diagnosticCause(): HttpClientError.HttpClientError | Schema.SchemaError | undefined {
    return this.#diagnosticCause;
  }
}

/**
 * A validated request identity and the cookies the browser must receive.
 * Null identity represents a successful anonymous session lookup.
 */
export interface SessionLookup {
  readonly principal: Principal | null;
  readonly setCookie: readonly string[];
}

/**
 * A remote session validator without auth database or signing-secret access.
 * Configuration and transport may be shared; credentials are supplied per call.
 */
export class RemoteSessions extends Context.Service<
  RemoteSessions,
  {
    /**
     * Validates the current request's cookie through the central auth authority.
     *
     * @param headers - The incoming request headers; only Cookie is forwarded.
     * @returns Validated identity or anonymous result with response cookies, or a
     *   typed unavailable failure retaining any response cookies for the caller.
     */
    readonly lookup: (
      headers: Headers.Headers,
    ) => Effect.Effect<SessionLookup, AuthServiceUnavailable>;
  }
>()("@template/auth/RemoteSessions") {}

/**
 * Constructs remote session validation using an injected native HTTP client.
 * No cookie jar, retry policy, or response cache is installed. The native client
 * owns tracing and interruption; the operation span adds the auth lookup boundary.
 * Native Cookies preserves separate Better Auth cookie names and attributes,
 * but collapses repeated names; do not use it for same-name, different-path cookies.
 *
 * @param options - The connection settings shared across requests.
 * @param options.baseURL - The canonical public auth origin.
 * @returns The session service requiring only an Effect HTTP transport.
 * @see https://alchemy.run/better-auth/guides/http-api-middleware/
 * @see https://better-auth.com/docs/concepts/session-management
 */
export const remoteSessionsLayer = (options: { readonly baseURL: string }) =>
  Layer.effect(
    RemoteSessions,
    Effect.gen(function* makeRemoteSessions() {
      const client = yield* HttpClient.HttpClient;
      const endpoint = new URL("/api/auth/get-session", options.baseURL).href;
      const lookup = Effect.fn("auth.sessions.lookup")(function* lookup(headers: Headers.Headers) {
        const { cookie } = headers;
        const response = yield* client
          .get(endpoint, {
            headers:
              cookie === undefined
                ? { accept: "application/json" }
                : {
                    accept: "application/json",
                    cookie,
                  },
          })
          .pipe(
            Effect.mapError((cause) => new AuthServiceUnavailable({ cause, reason: "Transport" })),
          );
        const setCookie = Cookies.toSetCookieHeaders(response.cookies);
        if (response.status !== 200) {
          return yield* new AuthServiceUnavailable({ reason: "Status", setCookie });
        }

        const structure = yield* HttpClientResponse.schemaBodyJson(SessionStructure)(response).pipe(
          Effect.mapError(
            (cause) => new AuthServiceUnavailable({ cause, reason: "Decode", setCookie }),
          ),
        );
        const session = yield* Schema.decodeUnknownEffect(Session)(structure).pipe(
          Effect.mapError(
            (cause) => new AuthServiceUnavailable({ cause, reason: "Identity", setCookie }),
          ),
        );
        yield* Effect.annotateCurrentSpan({ "auth.session.authenticated": session !== null });

        return {
          principal:
            session === null
              ? null
              : new Principal({
                  sessionId: session.session.id,
                  userId: session.user.id,
                }),
          setCookie,
        };
      });

      return RemoteSessions.of({ lookup });
    }),
  );
