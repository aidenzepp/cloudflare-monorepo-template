import * as Context from "effect/Context";
import type { Principal } from "@auth-client/contracts";

/**
 * The validated identity available only within an authenticated request.
 * Protected operations declare this service rather than accepting caller-supplied IDs.
 */
export class CurrentPrincipal extends Context.Service<CurrentPrincipal, Principal>()(
  "@template/auth/CurrentPrincipal",
) {}
