# Documentation

Start with [onboarding](onboarding.md) for the architecture, source map, local workflow, and approach to choosing native capabilities. Agents also follow [repository instructions](../AGENTS.md) and the relevant repo-local skills.

- [Shared authentication](auth.md): private auth Worker/D1, native migrations, typed SDK and Effect consumers, origins, and verification limits.
- [Future direction](future-direction.md): candidates for feature requests, frontend and design choices, and learning from Ratstack.
- [Alchemy on Cloudflare](alchemy/cloudflare/README.md): upstream references and guidance for implementing this stack.
- [Configuration and imports](alchemy/configuration.md): settings, project identity, providers, and source aliases.
- [Testing](alchemy/cloudflare/testing.md): cloud-test isolation, teardown, and interrupted-run recovery.
- [CI/CD](alchemy/cloudflare/ci-cd.md): checks, credentials, integration gating, deployment, and preview cleanup.
- [API documentation](alchemy/cloudflare/api-documentation.md): OpenAPI, Scalar, and caller discovery.
- [Validation](alchemy/cloudflare/validation.md): descriptive request errors and curated server failures.
- [Observability](alchemy/cloudflare/observability.md): native telemetry wiring and verification limits.
