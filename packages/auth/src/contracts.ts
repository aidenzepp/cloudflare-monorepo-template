import * as Schema from "effect/Schema";

/**
 * The stable identity required by protected application operations.
 * This value carries no auth database, signing secret, or session token authority.
 */
export class Principal extends Schema.Class<Principal>("auth/Principal")({
  sessionId: Schema.NonEmptyString,
  userId: Schema.NonEmptyString,
}) {}

/**
 * The identity projection of a standard Better Auth session response.
 * Unused SDK and plugin fields, including serialized dates, are accepted and
 * stripped rather than coupling remote authorization to the full auth schema.
 * The session owner must match the returned user before identity can be trusted.
 *
 * @see https://better-auth.com/docs/concepts/session-management
 */
export const AuthenticatedSession = Schema.Struct({
  session: Schema.Struct({ id: Schema.NonEmptyString, userId: Schema.NonEmptyString }),
  user: Schema.Struct({ id: Schema.NonEmptyString }),
}).check(
  Schema.makeFilter((value) =>
    value.session.userId === value.user.id
      ? undefined
      : { issue: "Session owner must match the returned user.", path: ["session", "userId"] },
  ),
);

/**
 * The validated identity projection returned for an authenticated session.
 */
export type AuthenticatedSessionValue = typeof AuthenticatedSession.Type;

/**
 * The public remote-session boundary; null denotes a successful anonymous lookup.
 * Transport or decoding failures must remain failures rather than becoming null.
 */
export const Session = Schema.NullOr(AuthenticatedSession);

/**
 * The authenticated identity projection or a successful anonymous result.
 */
export type SessionValue = typeof Session.Type;
