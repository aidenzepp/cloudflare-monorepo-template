import * as Config from "effect/Config";
import * as Schema from "effect/Schema";
import { Project } from "@infra/config/project";

/**
 * Restricts shared cookie domains to explicit lowercase parent domains.
 */
const ParentDomain = Schema.String.check(
  Schema.isPattern(/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/u),
);

/**
 * Defines cookie scope at the deployment boundary without guessing production domains.
 * Nonproduction deployments reject inherited shared domains and prefixes lacking
 * their stage suffix, so production cookies cannot leak into previews or tests.
 *
 * @param stage - The existing Alchemy stage identity.
 * @returns Validated cookie settings for the owning auth Worker.
 */
export const authCookieConfig = (stage: string) => {
  const domain =
    stage === Project.stages.production
      ? Schema.Union([Schema.Literal(""), ParentDomain])
      : Schema.Literal("");
  const prefix = Schema.String.check(
    Schema.isPattern(/^[a-zA-Z0-9_-]+$/u),
    Schema.makeFilter(
      (value) =>
        stage === Project.stages.production ||
        value.endsWith(`-${stage}`) ||
        "Nonproduction auth cookie prefixes must end with the stage name.",
    ),
  );

  return Config.all({
    cookieDomain: Config.schema(domain, "AUTH_COOKIE_DOMAIN").pipe(Config.withDefault("")),
    cookiePrefix: Config.schema(prefix, "AUTH_COOKIE_PREFIX").pipe(
      Config.withDefault(`template-auth-${stage}`),
    ),
  });
};
