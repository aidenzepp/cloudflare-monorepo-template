import * as Effect from "effect/Effect";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpApiBuilder from "effect/http-api/HttpApiBuilder";
import { AppApi } from "@auth/app/api";
import { DocumentationPaths } from "@auth/app/documentation";

/**
 * Serves auth discovery with application documentation links on the request origin.
 * Effect's Web Request conversion retains the original Cloudflare request URL,
 * so local, preview, and production links need no configured hostname.
 * Better Auth owns a separate API; discovery links to its upstream references
 * rather than implying those endpoints belong to the application specification.
 *
 * @see https://effect.website/docs/v4/api/effect/http/HttpServerRequest#toweb
 * @see https://llmstxt.org/
 */
export const LlmsLive = HttpApiBuilder.group(AppApi, "llms", (handlers) =>
  handlers.handle("get", () =>
    Effect.gen(function* describeAuth() {
      const incoming = yield* HttpServerRequest.HttpServerRequest;
      const request = yield* HttpServerRequest.toWeb(incoming).pipe(Effect.orDie);
      const { origin } = new URL(request.url);

      return `# Auth

> A standalone Better Auth service with email/password and GitHub sign-in, backed by Cloudflare D1 and an Effect HTTP API.

Use the application OpenAPI document for application endpoint paths, schemas, responses, and errors. Better Auth endpoints are documented separately in the upstream references below.

## Application API documentation

- [OpenAPI JSON](${new URL(DocumentationPaths.openapiJson, origin).href}): Machine-readable application API contract.
- [Interactive API reference](${new URL(DocumentationPaths.docs, origin).href}): Browse the application API and try requests.

## Better Auth documentation

- [API concepts](https://better-auth.com/docs/concepts/api): Calling Better Auth APIs and handling their responses.
- [Email and password](https://better-auth.com/docs/authentication/email-password): Account creation and password sign-in.
- [GitHub](https://better-auth.com/docs/authentication/github): GitHub OAuth sign-in.
- [Session management](https://better-auth.com/docs/concepts/session-management): Better Auth sessions and cookies.
- [OAuth proxy](https://better-auth.com/docs/plugins/oauth-proxy): Production callbacks for trusted local and staging environments.

`;
    }).pipe(Effect.withSpan("llms.get")),
  ),
);
