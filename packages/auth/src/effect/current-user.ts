import * as Context from "effect/Context";
import type { Principal } from "@auth-client/contracts";

/**
 * The validated identity available only within an authenticated request.
 * The value contains only validated user and session IDs, not a full user record.
 * Protected operations declare this service rather than accepting caller-supplied IDs.
 *
 * @see https://alchemy.run/better-auth/guides/http-api-middleware/
 */
export class CurrentUser extends Context.Service<CurrentUser, Principal>()(
  "@template/auth/CurrentUser",
) {}
