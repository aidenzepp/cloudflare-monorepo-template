import * as Config from "effect/Config";

/**
 * Groups Better Auth settings separately from external provider credentials.
 * Read during Auth layer construction so Alchemy discovers Worker bindings.
 * Secrets remain redacted until passed to the integration that consumes them.
 */
export const AuthEnvironment = Config.all({
  betterAuth: Config.all({
    oauthProxy: Config.all({
      secret: Config.Redacted("BETTER_AUTH_OAUTH_PROXY_SECRET"),
    }),
    productionURL: Config.String("BETTER_AUTH_PRODUCTION_URL"),
  }),
  providers: Config.all({
    github: Config.all({
      clientId: Config.String("GITHUB_CLIENT_ID"),
      clientSecret: Config.Redacted("GITHUB_CLIENT_SECRET"),
    }),
  }),
});
