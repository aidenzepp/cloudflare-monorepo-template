import * as Cloudflare from "alchemy/Cloudflare";
import type { HttpEffect } from "alchemy/Http";
import type { RuntimeContext } from "alchemy/RuntimeContext";

/**
 * Identifies the authentication authority without importing its implementation.
 * Composition roots provide the implementation Layer; consumers import only this
 * identifier so their bundles cannot retain auth persistence or signing secrets.
 *
 * @see https://alchemy.run/infrastructure-as-effects/runtime/#three-ways-to-declare-a-runtime
 */
export class AuthWorker extends Cloudflare.Worker<
  AuthWorker,
  {
    fetch: HttpEffect<RuntimeContext>;
  }
>()("Auth") {}
