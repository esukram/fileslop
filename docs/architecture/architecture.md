# Fileslop architecture

Fileslop is a small HTTP service. It stores uploaded files in an object store and returns a stable public URL.
The system has four components:

- **Server** (`server/`): accepts authenticated uploads and delivers files to the public.
- **Client CLI** (`client/`, npm package `fileslop`): uploads files from a shell. Humans and AI agents use it.
  The package also runs the server with `npx fileslop serve` (see [ADR-020](ADR-020.md)).
- **Agent skill** (`skills/file-upload/`): tells AI agents how to upload files and attach them to pull requests.
- **Object store**: AWS S3 or Hetzner Object Storage. It keeps the file content and metadata.

The server keeps a lookup index and a key file in a local data folder.
For product requirements, see [PRDs](../prds/prds.md).

```mermaid
flowchart LR
  human([Developer]) --> cli
  agent([AI agent]) --> cli["Client CLI<br/>fileslop or npx -y fileslop"]
  agent -. loads .-> skill["Agent skill<br/>SKILL.md"]
  cli -- "POST {prefix}/<br/>Bearer token" --> server
  reader([Reviewer in a browser]) -- "GET {prefix}/{id}/{filename}<br/>no token" --> server
  subgraph host [Server host]
    server[Fileslop server]
    data[("Data folder<br/>index.jsonl, keys.txt")]
  end
  server <--> data
  server -- "PUT, GET, and HEAD<br/>Signature V4" --> store[("Object store<br/>AWS S3 or Hetzner")]
```

## Architecture decision records

| ADR                   | Title                     | Decision                                                                                      |
| --------------------- | ------------------------- | --------------------------------------------------------------------------------------------- |
| [ADR-001](ADR-001.md) | Runtime                   | Use Node.js 24.2 or later, type stripping, and no runtime dependencies. ADR-020 adds a build. |
| [ADR-002](ADR-002.md) | Repository layout         | Use one pnpm workspace with `server/`, `client/`, `skills/file-upload/`, `e2e/`, and `docs/`. |
| [ADR-003](ADR-003.md) | Object store adapter      | Use one S3-protocol adapter with our own Signature V4 code for AWS S3 and Hetzner.            |
| [ADR-004](ADR-004.md) | Identifier and key layout | Use object keys with ISO week folders. ADR-019 replaces the UUID v4 identifiers.              |
| [ADR-005](ADR-005.md) | Lookup index              | Keep the index in memory and persist it in an append-only JSON Lines file.                    |
| [ADR-006](ADR-006.md) | Authentication            | Use Bearer tokens with a fixed prefix and store only their SHA-256 hashes.                    |
| [ADR-007](ADR-007.md) | Content type              | Require the client to send the content type. The server never sniffs.                         |
| [ADR-008](ADR-008.md) | No overwrite              | Use an index guard and conditional S3 writes. ADR-019 replaces the 409 after a collision.     |
| [ADR-009](ADR-009.md) | Header validation         | Validate filename and metadata headers strictly and reject invalid values.                    |
| [ADR-010](ADR-010.md) | Safe delivery             | Deliver files with `nosniff`, a sandbox policy, and immutable cache headers.                  |
| [ADR-011](ADR-011.md) | Upload size               | Buffer the body in memory up to 25 MiB by default.                                            |
| [ADR-012](ADR-012.md) | Configuration             | Use `FILESLOP_` variables and a client JSON file. ADR-020 replaces the `.env` file.           |
| [ADR-013](ADR-013.md) | Client CLI design         | Publish a compiled `fileslop` package with agent-friendly output and exit codes.              |
| [ADR-014](ADR-014.md) | Testing                   | Use `node:test` with unit tests and end-to-end tests against a mock S3 server.                |
| [ADR-015](ADR-015.md) | Tooling                   | Use TypeScript 6.0, ESLint 10, Prettier 3, and pnpm with a release age delay.                 |
| [ADR-016](ADR-016.md) | GitHub and delivery       | Use rulesets, pinned actions, CI checks, and releases with provenance to npm and GHCR.        |
| [ADR-017](ADR-017.md) | Agent skill               | Supply a short `SKILL.md` for uploads and pull request artifacts.                             |
| [ADR-018](ADR-018.md) | Documentation language    | Write all text in ASD-STE100 Simplified Technical English.                                    |
| [ADR-019](ADR-019.md) | File identifiers          | Use 24-character Bech32m identifiers and create a new identifier after a collision.           |
| [ADR-020](ADR-020.md) | Server in the npm package | Run the server with `npx fileslop serve`. It needs the config file `~/.config/fileslop/.env`. |
| [ADR-021](ADR-021.md) | Client installation       | Install the client globally, with `npx -y` as the fallback. The client also reads `.env`.     |
| [ADR-022](ADR-022.md) | Identifiers in the log    | Accept file identifiers in the server log. Operators must keep the log confidential.          |
