# Contributing to jikeyan-research-mcp

Thank you for helping improve an open, no-auth research toolchain for clinicians, statisticians, nurses, librarians and AI agents. This project is MIT-licensed; contributions of code, tests, datasets, translations and documentation are welcome from anyone.

## Ground rules

1. **Zero-auth must stay the default.** Every tool has to work with an empty environment. Optional Academic BYOK channels may add throughput or enrichment, but a missing or invalid key must never fail a tool, and the zero-auth path must remain fully tested.
2. **Legal public APIs only.** New adapters must use official public endpoints, respect their terms and rate limits, and never bypass a paywall, subscription or publisher access control. Unpaywall may only be used to report legal open-access copies.
3. **No credentials or personal data.** Never commit API keys, tokens, private keys, e-mail addresses, patient identifiers or protected health information. Runtime keys belong in the local process environment and must never be logged, echoed or returned; expose boolean `configured` flags only.
4. **No unverifiable metrics.** Do not add journal ranking, impact factor, quartile or similar claims. Cite the paper, standard or API documentation behind any methodological change.
5. **Offline tests are mandatory.** Unit tests must run with an injected `fetch` mock and no network. Statistical engines should be checked against a published formula or a reference implementation.
6. **Be respectful and evidence-based.** Disagreement is fine; unsupported claims and personal attacks are not.

## Development setup

```bash
npm install
npm test            # node --test: unit + MCP stdio E2E
npm run test:unit
npm run test:e2e
```

Requirements: Node.js >= 20 (CI runs 20, 22 and 24), pure ESM, only two runtime dependencies (`@modelcontextprotocol/sdk` and `zod`). Do not add a runtime dependency without a clear justification in the pull request.

## Project layout

* `bin/jikeyan-research-mcp.js` — stdio entry point.
* `src/tools/` — one module per MCP tool, each exporting `name`, `title`, `description`, a strict `zod` `inputSchema` and `run(params, deps)`.
* `src/tools/index.js` — tool registry; every new tool must be added here.
* `src/lib/` — shared pure helpers (statistics, literature parsing, HTTP, response formatting, optional Academic BYOK).
* `src/server.js` — `McpServer` wiring, annotations and error formatting.
* `datasets/` — CC-BY-4.0 structured datasets.
* `test/unit/` and `test/e2e/` — deterministic offline tests and the stdio end-to-end test.

## Adding a tool

1. Create `src/tools/your-tool.js` with the standard four exports and a `.strict()` schema.
2. Register it in `src/tools/index.js` and bump the tool count everywhere it is stated (`package.json`, `server.json`, `glama.json`, `smithery.yaml`, `README.md`, tool-count tests).
3. Accept `deps.fetchImpl` for any network call so tests never touch the network, and isolate every upstream request so one failure degrades gracefully.
4. Add unit tests covering: the happy path, schema validation, a partial upstream failure, and the exact output contract.
5. Add a `tools/call` block to `test/e2e/stdio.test.js` and update the expected tool list.
6. Document the tool in the README table (English and Chinese) with one example call.
7. Keep the tool description in English, over 100 characters, and end with a period. Include the relevant compliance boundary.

## Adding an optional Academic BYOK channel

* Read configuration through `src/lib/academic-byok.js` (academic BYOK) or `src/lib/hosted-tools.js` (opt-in hosted pilot); do not read `process.env` directly in a tool, and support an injected `deps.env` in tests.
* Pass secrets in headers (`x-api-key`) or query parameters exactly where the provider expects them.
* Redact credential-bearing URLs with `redactUrl` and free-text errors with `redactSecrets` before anything reaches a response.
* Never place key material in `public_apis`, `sources_queried`, logs or Markdown.
* Add the variable to `get_academic_byok_status`, its free registration URL, and the README BYOK table.
* Extend `test/unit/academic-byok.test.js` with a test proving the header/query parameter is applied **and** a test proving no raw value appears in any output or error.

## Tests and continuous integration

* `npm test` must pass locally with no network access.
* The stdio E2E test spawns the server with a hermetic environment; do not depend on a developer's personal keys.
* Pull requests run on Node 20, 22 and 24. A red matrix is a blocker; fix the underlying issue rather than skipping a test.
* Prefer deterministic fixtures over sleeping or retrying. Tests should complete in seconds.

## Pull request checklist

- [ ] The change is focused and the diff is easy to review.
- [ ] `npm test` is green locally.
- [ ] New behaviour has offline tests, including failure and redaction paths.
- [ ] Tool counts, versions and manifests are consistent.
- [ ] Compliance redlines are preserved and documented where relevant.
- [ ] No credentials, e-mail addresses, patient data or paywalled text are included.
- [ ] README (English and Chinese) and `CONTRIBUTING.md` are updated when the public surface changes.

Open a pull request from your branch with a short description, the motivation, the test commands you ran and any follow-up work. Release tagging and package publication are performed by the maintainers.

## Translations and documentation

Translations of tool descriptions, README sections and tutorials are valuable contributions. Keep English tool descriptions authoritative for agent routing, and place Chinese or additional-language material in the matching README section. Use the same terminology as the existing glossary.

## Reporting issues

Include the tool name, the exact arguments, the returned payload or error text, your Node version and whether optional BYOK variables were configured (never paste the values). For a methodology issue, include the paper, formula or reference implementation that supports the correction.

## Licensing

By contributing you agree that code is released under the MIT licence and dataset contents under CC-BY-4.0, consistent with the repository `LICENSE`. Do not contribute material whose licence is incompatible with these terms.
