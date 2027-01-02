# Changelog

All notable changes to this repository are in this file. The newest entry is at the top.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). The versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Fixed

- Server: a `HEAD` request for a file does not download the file from the object store anymore. The server sends a `HEAD` request to the store. Status and headers do not change.
- Server: a request with an invalid URL, for example `//`, returns 400 `invalid_url` instead of 500 `internal_error`. The server does not write a stack trace to the log.
- Server: the number of concurrent uploads has a limit, to limit the memory that parallel uploads use. The new variable `FILESLOP_MAX_CONCURRENT_UPLOADS` sets it. The default is 4. More uploads get 503 `too_many_uploads` with a `Retry-After` header.
- Client: for status 503, the `Fix:` line tells the user to wait and to run the command again.

## [0.3.3] - 2027-01-02

This maintenance release rebuilds the server container image on an updated Node.js base image and updates a development dependency. CLI and server behavior remain unchanged.

### Changed

- Repository: updated the development dependency `typescript-eslint` from 8.76.0 to 8.77.0.

### Security

- Server: updated the container base image `node:26-alpine` digest from `6bd9ab4` to `5f34ae8`. This updates Node.js from 26.13.1 to 26.15.1, which fixes CVE-2026-143945 in `JSON.parse`. The server does not parse JSON from requests, so the practical risk is low.

## [0.3.2] - 2026-12-22

This maintenance release updates development tools and GitHub Actions. CLI and server behavior remain unchanged.

### Changed

- Updated `@types/node` to 26.6.12, `eslint` to 10.17.0, `prettier` to 3.10.3, and `typescript-eslint` to 8.76.0.
- Updated `actions/setup-node` from 7.1.0 to 7.2.0 in the CI and release workflows.

## [0.3.1] - 2026-12-08

Maintenance release that updates the server container base image, development dependencies, and CI workflows. The CLI and server behavior do not change.

### Changed

- Server: updated the container base image `node:26-alpine` digest from `c6ad9e9` to `6bd9ab4`.
- Repository: updated development dependencies (`@types/node` to 26.6.11, `eslint` to 10.16.0, `prettier` to 3.10.1, `typescript-eslint` to 8.74.0) and transitive development dependencies (`cross-spawn` to 7.1.2, `minimatch` to 11.0.10).
- Repository: updated `pnpm/action-setup` in the GitHub Actions workflows from 6.1.0 to 6.1.1 and enabled manual `workflow_dispatch` runs for CI.

## [0.3.0] - 2026-11-07

The npm package `fileslop` also runs the server: `npx fileslop serve`.
The server now needs a config file. This is a breaking change for container users and for starts from the sources.

### Added

- Client: the client also reads `FILESLOP_URL` and `FILESLOP_TOKEN` from `~/.config/fileslop/.env`, the same file format as the server. Environment variables win over `.env`, and `.env` wins over `config.json`. `fileslop config` shows the path in the field `envFile`.
- Documentation and skill: install the client one time with `npm install -g fileslop`, then run `fileslop …`. Without installation, `npx -y fileslop` continues to work. The skill tells agents to use it if the shell does not find `fileslop`.
- Client: the commands `fileslop serve` and `fileslop issue-key <username>` run the server from the npm package. `fileslop help serve` shows the server help.

### Changed

- Server (breaking): the server reads its configuration from `~/.config/fileslop/.env` (`$XDG_CONFIG_HOME/fileslop/.env`). `--config <file>` gives a different path. Without the file, `serve` and `issue-key` stop with exit code 2. Real environment variables still win over the file.
- Server (breaking): the container image reads the config file from `/config/fileslop/.env`. `docker run --env-file` alone does not start the server. Mount the file: `-v ./fileslop.env:/config/fileslop/.env:ro`.
- Server (breaking): the server does not read `.env` from the current folder. The default data folder is `~/.config/fileslop` instead of `./data`. The container image still uses `/data`.
- Server: error messages start with `fileslop:` and have a `Fix:` line.
- Skill: the agent skill has the new name `file-upload`. The old name was `fileslop`. The install command `npx skills add esukram/fileslop` does not change. If you installed the old skill, remove it with `npx skills remove fileslop`.

### Security

- Server: the server creates a new data folder with mode `0700` and `index.jsonl` with mode `0600`. The index lists all file identifiers.

## [0.2.0] - 2026-10-29

File URLs are shorter. New files get a 24-character identifier with a checksum, and the server handles identifier collisions itself. Links from 0.1.x continue to work.
This release has breaking changes for clients that check the identifier format or expect 409 `conflict`.

### Changed

- Server (breaking): new files get a short identifier with 24 characters instead of a UUID: 18 random Bech32 characters and a Bech32m checksum. URLs are 12 characters shorter. Clients that check the identifier format must accept the new format. Links from 0.1.x continue to work.
- Server (breaking): after an identifier collision, the server creates a new identifier. It does not return 409 `conflict` anymore. After three collisions in sequence, it returns 500 `internal_error`. Clients must not expect 409.

### Fixed

- Server: the server closes the response of the object store when a key exists already.
- Documentation: the known problem with the Dynatrace OneAgent names the correct cause. Real User Monitoring changes incoming requests and HTML responses, not outgoing requests.

## [0.1.1] - 2026-10-29

The first release that the release workflow publishes to npm with provenance. It fixes two CodeQL findings.

### Security

- Client: the CLI checks and reads the upload file through one file descriptor, so that the check and the read see the same file.
- Server: the server checks and reads `keys.txt` through one file handle.
- Server: the request log replaces control and non-ASCII characters in the path, so that a request cannot forge log lines.

### Added

- Documentation: a start page `docs/index.md` that links to all documents.
- Documentation: Mermaid diagrams in the architecture decisions and PRDs.
- Documentation: the one-time npm publishing setup in the operations guide.

### Changed

- Client: the README links to the documentation on GitHub, so that the links also work on npmjs.com.

## [0.1.0] - 2026-10-29

The first release. People and AI agents can now share files with one command. GitHub cannot attach arbitrary files to pull requests, so a link is necessary.

### Added

- Server: upload a file with `POST <prefix>/` and get its public URL as JSON. The server stores the file in AWS S3 or in Hetzner Object Storage.
- Server: read a file with `GET <prefix>/<id>/<filename>`. The response has the media type that the client declared.
- Server: uploads need a token. Every token starts with `es.fs1.key.`, so that secret scanners can find leaked tokens. The server stores only token hashes.
- Server: the `issue-key` command creates a token. The running server accepts new tokens and drops removed tokens without a restart.
- Server: each file gets a new UUID. The server never overwrites a file. Files go to `<base dir>/<ISO year>-<ISO week>/<id>/<filename>` in the bucket.
- Server: the server stores the uploader, the file name, and the optional repository owner, repository and provider as object metadata.
- Server: a container image `ghcr.io/esukram/fileslop-server` for `linux/amd64` and `linux/arm64`.
- Client: the `fileslop` CLI uploads a file and prints the URL as JSON. Its help and error messages tell humans and agents how to fix problems.
- Client: the CLI reads the repository metadata from the git remote `origin`.
- Skill: the `fileslop` agent skill teaches agents to upload artifacts and to attach them to pull requests. Install it with `npx skills add esukram/fileslop`.
- Documentation: product requirements, architecture decisions and an operations guide.
- Repository: CI on Node.js 24 and 26, and a release workflow for the GitHub release, the container image and npm.

[Unreleased]: https://github.com/esukram/fileslop/compare/v0.3.3...HEAD
[0.3.3]: https://github.com/esukram/fileslop/compare/v0.3.2...v0.3.3
[0.3.2]: https://github.com/esukram/fileslop/compare/v0.3.1...v0.3.2
[0.3.1]: https://github.com/esukram/fileslop/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/esukram/fileslop/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/esukram/fileslop/compare/v0.1.1...v0.2.0
[0.1.1]: https://github.com/esukram/fileslop/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/esukram/fileslop/releases/tag/v0.1.0
