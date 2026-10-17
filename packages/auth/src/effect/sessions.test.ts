import { describe, expect, test } from "bun:test";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import { Cookies, Headers, HttpClient, HttpClientError, HttpClientResponse } from "effect/http";
import {
  AuthServiceUnavailable,
  RemoteSessions,
  remoteSessionsLayer,
} from "@auth-client/effect/sessions";

/**
 * The SDK wire projection, including unrelated fields that authorization ignores.
 */
const sessionBody = {
  session: { expiresAt: "2026-11-01T00:00:00Z", id: "session-1", userId: "user-1" },
  user: { createdAt: "2026-01-01T00:00:00Z", email: "person@example.com", id: "user-1" },
};

/**
 * The renewal and clearing cookies whose expiry commas must not combine headers.
 */
const cookieHeaders = [
  "better-auth.session_token=renewed-secret; Expires=Sun, 01 Nov 2026 00:00:00 GMT; Path=/; HttpOnly; Secure; SameSite=Lax",
  "better-auth.session_data=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Lax",
];

/**
 * Provides an injected native client without a network or shared cookie jar.
 *
 * @param client - The transport for this test.
 * @returns The remote session layer targeting the canonical auth origin.
 */
const sessions = (client: HttpClient.HttpClient) =>
  remoteSessionsLayer({ baseURL: "https://auth.example.com" }).pipe(
    Layer.provide(Layer.succeed(HttpClient.HttpClient, client)),
  );

/**
 * Creates a native response with independent cookie headers.
 *
 * @param body - The body to return without JSON conversion.
 * @param status - The HTTP response status.
 * @returns The injectable native client.
 */
const respond = (body: string, status = 200) =>
  HttpClient.make((request) => {
    const headers = new globalThis.Headers({ "content-type": "application/json" });
    for (const cookie of cookieHeaders) {
      headers.append("set-cookie", cookie);
    }

    return Effect.succeed(
      HttpClientResponse.fromWeb(request, new Response(body, { headers, status })),
    );
  });

/**
 * Executes one lookup through its injected client.
 *
 * @param client - The native transport used for this lookup.
 * @returns The session outcome or typed unavailable failure.
 */
const lookup = (client: HttpClient.HttpClient) =>
  Effect.gen(function* lookupWithClient() {
    const service = yield* RemoteSessions;

    return yield* service.lookup(Headers.fromInput({ cookie: "session=private-secret" }));
  }).pipe(Effect.provide(sessions(client)));

describe("remote sessions", () => {
  test("decodes the SDK wire projection and forwards only the current cookie", async () => {
    const client = HttpClient.make((request, url) => {
      expect(request.method).toBe("GET");
      expect(url.href).toBe("https://auth.example.com/api/auth/get-session");
      expect(request.headers.cookie).toBe("session=private-secret");
      expect(request.headers.host).toBeUndefined();
      expect(request.headers["x-user-id"]).toBeUndefined();

      return Effect.succeed(HttpClientResponse.fromWeb(request, Response.json(sessionBody)));
    });
    const result = await Effect.runPromise(
      Effect.gen(function* result() {
        const service = yield* RemoteSessions;

        return yield* service.lookup(
          Headers.fromInput({
            cookie: "session=private-secret",
            host: "untrusted.example",
            "x-user-id": "forged",
          }),
        );
      }).pipe(Effect.provide(sessions(client))),
    );
    expect(result.principal).toEqual({ sessionId: "session-1", userId: "user-1" });
  });

  test("keeps successful anonymous lookup distinct and retains separate cookies", async () => {
    const result = await Effect.runPromise(lookup(respond("null")));
    expect(result.principal).toBeNull();
    expect(result.setCookie).toHaveLength(2);
    expect(Cookies.toSetCookieHeaders(Cookies.fromSetCookie(result.setCookie))).toEqual([
      ...result.setCookie,
    ]);

    const authenticated = await Effect.runPromise(lookup(respond(JSON.stringify(sessionBody))));
    expect(authenticated.setCookie).toEqual(result.setCookie);
  });

  for (const [body, status, reason] of [
    ["null", 503, "Status"],
    ["not json", 200, "Decode"],
    [JSON.stringify({ user: { id: "user-1" } }), 200, "Decode"],
    [JSON.stringify({ ...sessionBody, user: { id: "someone-else" } }), 200, "Identity"],
  ] as const) {
    test(`fails closed for ${reason} without losing or serializing cookies`, async () => {
      const failure = await Effect.runPromise(lookup(respond(body, status)).pipe(Effect.flip));
      expect(failure).toBeInstanceOf(AuthServiceUnavailable);
      expect(failure.reason).toBe(reason);
      expect(failure.setCookie).toHaveLength(2);

      const encoded = Schema.encodeSync(AuthServiceUnavailable)(failure);
      expect(encoded).toEqual({
        _tag: "AuthServiceUnavailable",
        message: "Authentication service is unavailable.",
        reason,
      });
      expect(JSON.stringify(failure)).not.toContain("renewed-secret");
      expect(JSON.stringify(encoded)).not.toContain("setCookie");
    });
  }

  test("turns transport failures into a safe unavailable error", async () => {
    const client = HttpClient.make((request) =>
      Effect.fail(
        new HttpClientError.HttpClientError({
          reason: new HttpClientError.TransportError({
            cause: new Error("private-secret"),
            request,
          }),
        }),
      ),
    );
    const failure = await Effect.runPromise(lookup(client).pipe(Effect.flip));
    expect(failure.reason).toBe("Transport");
    expect(failure.setCookie).toEqual([]);
    expect(failure.diagnosticCause).toBeDefined();
    expect(JSON.stringify(failure)).not.toContain("private-secret");
  });

  test("keeps concurrent request credentials isolated and never adds a cookie jar", async () => {
    const seen: string[] = [];
    const client = HttpClient.make((request) =>
      Effect.gen(function* respondToRequest() {
        const { cookie } = request.headers;
        seen.push(cookie ?? "anonymous");
        yield* Effect.yieldNow;

        return HttpClientResponse.fromWeb(
          request,
          Response.json(
            cookie
              ? {
                  session: { id: cookie, userId: cookie },
                  user: { id: cookie },
                }
              : null,
          ),
        );
      }),
    );
    const results = await Effect.runPromise(
      Effect.gen(function* results() {
        const service = yield* RemoteSessions;

        return yield* Effect.all(
          [
            service.lookup(Headers.fromInput({ cookie: "first" })),
            service.lookup(Headers.fromInput({ cookie: "second" })),
            service.lookup(Headers.empty),
          ],
          { concurrency: "unbounded" },
        );
      }).pipe(Effect.provide(sessions(client))),
    );
    expect(results.map((result) => result.principal?.userId ?? null)).toEqual([
      "first",
      "second",
      null,
    ]);
    expect(new Set(seen)).toEqual(new Set(["anonymous", "first", "second"]));
  });

  test("interrupts the native request and aborts its transport signal", async () => {
    let signal: AbortSignal | undefined;
    await Effect.runPromise(
      Effect.gen(function* interruptLookup() {
        const started = yield* Deferred.make<boolean>();
        const client = HttpClient.make((_request, _url, transportSignal) =>
          Effect.gen(function* respondToRequest() {
            signal = transportSignal;
            yield* Deferred.succeed(started, true);

            return yield* Effect.never;
          }),
        );
        const fiber = yield* lookup(client).pipe(Effect.forkChild);
        yield* Deferred.await(started);
        yield* Fiber.interrupt(fiber);
      }),
    );
    expect(signal?.aborted).toBe(true);
  });
});
