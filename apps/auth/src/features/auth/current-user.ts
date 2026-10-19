import * as Context from "effect/Context";
import * as Schema from "effect/Schema";

/**
 * The user fields exposed by authenticated application endpoints, excluding tokens.
 */
export const User = Schema.Struct({
  email: Schema.String,
  id: Schema.String,
  name: Schema.String,
});

/**
 * Supplies the authenticated user to a protected handler for the current request.
 *
 * @see https://alchemy.run/better-auth/tutorial/part-4/#describe-the-current-user
 */
export class CurrentUser extends Context.Service<CurrentUser, typeof User.Type>()(
  "app/CurrentUser",
) {}
