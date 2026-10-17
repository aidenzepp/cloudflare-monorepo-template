import { expect, test } from "bun:test";
import * as Schema from "effect/Schema";
import { createAuthClient } from "@auth-client/client";
import { AuthenticatedSession, Principal, Session } from "@auth-client/contracts";

/**
 * A standard Better Auth JSON response with optional plugin fields.
 */
const wireSession = {
  session: {
    createdAt: "2026-10-17T12:00:00.000Z",
    expiresAt: "2026-10-24T12:00:00.000Z",
    id: "session-one",
    token: "opaque-session-token",
    updatedAt: "2026-10-17T12:00:00.000Z",
    userId: "user-one",
  },
  user: {
    createdAt: "2026-10-17T12:00:00.000Z",
    email: "person@example.com",
    emailVerified: true,
    id: "user-one",
    name: "Person",
    timezone: "America/Chicago",
    updatedAt: "2026-10-17T12:00:00.000Z",
  },
};

test("stock SDK uses the configured authority and credentialed session requests", async () => {
  const requests: { url: string; credentials: RequestCredentials | undefined }[] = [];
  const client = createAuthClient({ baseURL: "https://auth.example.com" });
  const response = await client.getSession({
    fetchOptions: {
      customFetchImpl: (url, init) => {
        requests.push({
          credentials: init?.credentials,
          url: new URL(url instanceof Request ? url.url : url).href,
        });

        return Promise.resolve(Response.json(wireSession));
      },
    },
  });
  expect(requests).toEqual([
    { credentials: "include", url: "https://auth.example.com/api/auth/get-session" },
  ]);
  expect(response.error).toBeNull();
  expect(response.data?.user.id).toBe("user-one");
  expect(response.data?.session.expiresAt).toBeInstanceOf(Date);
  expect(client.signIn.email).toBeFunction();
  expect(client.signIn.social).toBeFunction();
  expect(client.signOut).toBeFunction();
});

test("session contract accepts SDK fields while exposing only consistent identity", () => {
  expect(Schema.decodeUnknownSync(Session)(wireSession)).toEqual({
    session: { id: "session-one", userId: "user-one" },
    user: { id: "user-one" },
  });
  expect(Schema.decodeUnknownSync(Session)(null)).toBeNull();
  expect(Schema.is(AuthenticatedSession)(wireSession)).toBe(true);
  expect(
    Schema.decodeUnknownSync(Principal)({ sessionId: "session-one", userId: "user-one" }),
  ).toEqual(new Principal({ sessionId: "session-one", userId: "user-one" }));
});

test.each([
  undefined,
  {},
  { ...wireSession, user: { id: "" } },
  { ...wireSession, session: { id: "", userId: "user-one" } },
  { ...wireSession, session: { id: "session-one", userId: "" } },
  { ...wireSession, session: { id: "session-one", userId: "another-user" } },
  { ...wireSession, user: { id: 123 } },
])("session contract rejects malformed or inconsistent identity: %j", (input) => {
  expect(Schema.is(Session)(input)).toBe(false);
});
