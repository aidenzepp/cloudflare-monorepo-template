import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

/**
 * Accepts canonical HTTP origins, with plain HTTP restricted to local development.
 * Paths, credentials, wildcards, query strings, and fragments cannot broaden the
 * credentialed origin allowlist.
 */
export const AuthOrigin = Schema.URLFromString.check(
  Schema.makeFilter(
    (url) =>
      ((url.protocol === "https:" ||
        (url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))) &&
        url.username === "" &&
        url.password === "" &&
        url.pathname === "/" &&
        url.search === "" &&
        url.hash === "" &&
        !url.hostname.includes("*")) ||
      "Use an exact HTTPS origin, or HTTP on localhost, without credentials, paths, queries, or wildcards.",
  ),
);

/**
 * Validates explicit parent domains without wildcard or leading-dot ambiguity.
 */
const CookieDomain = Schema.String.check(
  Schema.isPattern(/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/u, {
    message:
      "Set AUTH_COOKIE_DOMAIN to an explicit lowercase parent domain, without a leading dot or wildcard.",
  }),
);

/**
 * The validated origins and cookie scope consumed by the sole auth authority.
 */
export const AuthRuntimeSettings = Schema.Struct({
  cookieDomain: Schema.Union([Schema.Literal(""), CookieDomain]),
  cookiePrefix: Schema.String.check(Schema.isPattern(/^[a-zA-Z0-9_-]+$/u)),
  origin: AuthOrigin,
  trustedOrigins: Schema.Array(AuthOrigin),
}).check(
  Schema.makeFilter((config) => {
    if (config.cookieDomain === "") {
      return true;
    }

    const origins = [config.origin, ...config.trustedOrigins];

    return (
      origins.every(
        (origin) =>
          origin.protocol === "https:" &&
          (origin.hostname === config.cookieDomain ||
            origin.hostname.endsWith(`.${config.cookieDomain}`)),
      ) ||
      "Shared cookies require HTTPS and every configured origin must belong to AUTH_COOKIE_DOMAIN. Omit it for host-only cookies."
    );
  }),
);

/**
 * The decoded authentication settings, with URLs validated before construction.
 */
export type AuthRuntimeConfig = typeof AuthRuntimeSettings.Type;

/**
 * Defines Worker-bound settings and isolates default local/preview cookie names by stage.
 * Alchemy discovers Config during construction and binds supplied values into the
 * Worker; the deployment process environment is never read from a request.
 *
 * @param stage - The owning Alchemy stage used to isolate cookie names.
 * @returns The validated runtime configuration, failing on unsafe supplied settings.
 * @see https://alchemy.run/cloudflare/security/secrets-env/
 */
export const authRuntimeConfig = (stage: string) =>
  Config.all({
    cookieDomain: Config.String("AUTH_COOKIE_DOMAIN").pipe(Config.withDefault("")),
    cookiePrefix: Config.String("AUTH_COOKIE_PREFIX").pipe(
      Config.withDefault(`template-auth-${stage}`),
    ),
    origin: Config.schema(AuthOrigin, "AUTH_ORIGIN").pipe(
      Config.withDefault(new URL("http://localhost:3000")),
    ),
    trustedOrigins: Config.Array(AuthOrigin, "AUTH_TRUSTED_ORIGINS").pipe(Config.withDefault([])),
  }).pipe(
    Config.mapEffect((value) =>
      Schema.decodeUnknownEffect(AuthRuntimeSettings)({
        ...value,
        origin: value.origin.href,
        trustedOrigins: value.trustedOrigins.map((origin) => origin.href),
      }).pipe(Effect.mapError((cause) => new Config.ConfigError(cause))),
    ),
  );
