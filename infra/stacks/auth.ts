import * as Alchemy from "alchemy";
import * as Cloudflare from "alchemy/Cloudflare";
import * as Effect from "effect/Effect";
import AuthApi from "@auth/app/worker";
import { Project } from "@infra/config/project";

/**
 * Provisions the standalone auth application with persistent local state.
 * Preserve its .alchemy directory to retain resource identities and signing secrets.
 *
 * @see https://alchemy.run/better-auth/tutorial/part-1/#create-the-stack
 */
export default Alchemy.Stack(
  `${Project.stackName}-auth`,
  { providers: Cloudflare.providers(), state: Alchemy.localState() },
  Effect.gen(function* provisionAuth() {
    const api = yield* AuthApi;

    return { url: api.url };
  }),
);
