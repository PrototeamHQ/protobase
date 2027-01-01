---
title: Deploy
description: Ship a project as one bundle folder and run it with the serve runtime, on a host of your own or on Protobase Cloud from a push to GitHub.
---

A project ships as one bundle folder; the host runs protobase around it. An app on Protobase Cloud deploys from a push to its GitHub branch instead, which builds and serves the bundle for it (see [Protobase Cloud](#protobase-cloud)).

```sh
bun run --cwd tests/apps/erp protobase build    # the bundle to ship: tests/apps/erp/dist/
bun run build:serve                     # the runtime the host carries: dist/protobase-serve.js
bun --no-install /opt/protobase/protobase-serve.js /app/protobase.config.js   # on the host: the API
```

Both builds write plain JavaScript that Node and Bun load as it is. For a host that runs Bun, as the images below do, add `--bun` to either: Bun's bundler then writes the final file, the form Bun loads without transpiling, and the build needs `bun` on `PATH` ([details](/reference/cli/#the-config-module)).

The bundle holds three things, more when the project has migrations or the config uses native add-ons:

```
dist/
  protobase.config.js     the config module, run by the serve runtime
  migrations/             only with migrations: the project's db/migrations/*.sql and protobase.snapshot.json, which `migrate` applies
  node_modules/           only with native add-ons: those packages, with linux x64 and arm64 binaries
  public/                 the admin app (index.html and content-hashed assets/), the project's theme,
                          protobase.theme.css, and its icons, protobase.favicon.svg and the PNGs the project has
  protobase.bundle.json   the manifest: which paths go to the server, which Protobase version built it and
                          the app's version
```

The host serves `public/` itself and sends only the manifest's `api` paths to the runtime (`/api` and the two OAuth discovery documents of [MCP clients](/reference/auth/#oauth-for-mcp-clients)), and `/.well-known/webauthn` for an app on [several origins](/reference/auth/#several-origins), which the manifest does not list, so loading the UI never needs a running container. With the UI it sends `X-Frame-Options: DENY` and `Content-Security-Policy: frame-ancestors 'none'; frame-src 'none'`, as `protobase serve` does, so no other site frames the app's pages and a page loads no frame but those it writes itself, and for `frames/` `Content-Security-Policy: sandbox; default-src 'none'; frame-ancestors 'none'`, `X-Content-Type-Options: nosniff` and `Cross-Origin-Resource-Policy: same-origin`, so a frame's page opened by itself runs nothing. The runtime serves the API alone; `protobase serve dist` serves the whole folder the same way, to check a bundle locally. The host passes `DATABASE_URL`, `PORT` (default 8787) and optionally `PROTOBASE_DB_CONNECTIONS` (the connections the app may open, so its functions and jobs leave one to requests, see [`serve`](/reference/cli/#serve)), `REQUEST_LOG`, `PROTOBASE_SMTP_URL` and `PROTOBASE_MAIL_FROM` (the mail server and sender for [password reset](/reference/auth/#password-reset) and emailed sign-in codes) `PROTOBASE_APP_NAME` (the app's name in that mail, see [`name`](/reference/config/app/#name)) `PROTOBASE_SIGN_IN_*` (providers people with an account sign in with, the [platform sign-in providers](/reference/auth/#platform-sign-in-providers)) `PROTOBASE_OPERATOR_*` (the provider its staff sign in with for [staff sign-in](/reference/auth/#staff-sign-in)), `PROTOBASE_ORIGINS` and `PROTOBASE_PASSKEY_DOMAIN` (the app's [other origins](/reference/auth/#several-origins) and its passkey domain) `PROTOBASE_CORS_ORIGINS` (the websites that may call its API, see [CORS](/reference/api/#cors)), `PROTOBASE_TRUSTED_PROXIES` (the proxies in front of the runtime, whose `X-Forwarded-For` names the client the sign-in limits count, see [Client addresses](/reference/auth/#client-addresses)) and `PROTOBASE_SENTRY_DSN` (the app's [error tracker](/reference/api/#error-reporting)), `PROTOBASE_URL` and `PROTOBASE_SECRET` (the app's address and secret, unless its config sets [`url` and `secret`](/reference/config/app/)), plus the project's own settings, which its config reads where it serves. The runtime and the config module are plain JavaScript for Bun: no install, no TypeScript, no writes. The runtime supplies protobase and the dependencies it runs on the server (`pg`, `postgres`, `kysely`, `better-auth`, ...), so the config module carries only the project's code and the other packages it uses. Each release lists the modules it supplies in `@protobase/cli/host-modules.json` (see [the config module](/reference/cli/#the-config-module)), for a host to check a bundle's imports against the runtime that serves it. The manifest's `protobase` is the version the bundle was built with, the building CLI's in a [bundled project](/reference/versioning/#bundled-and-locked-projects) and the installed one in a locked project, and the host serves the bundle on the runtime of that version (see [Versioning](/reference/versioning/#bundles-and-runtimes)). The manifest format and the routing rules are in the CLI reference: [`build`](/reference/cli/#build), [`build-serve`](/reference/cli/#build-serve) and [`serve`](/reference/cli/#serve).

## Migrations

Serving never changes the database: the bundle carries the project's `db/migrations` and `protobase.snapshot.json` as `migrations/`, and the runtime's `migrate <bundle>` applies the app's pending migrations and the framework's own steps the snapshot records, such as the auth and jobs schemas, before a new version serves, with no other writes while it runs, as [`protobase migrate`](/reference/cli/#migrate) does. It applies them behind a lock, recording the files in `migrations.applied` and the framework's steps in `migrations.history`, as `protobase migrate` does, so a database either one migrated is current for the other, and a second run while one runs stops at once instead of waiting. The files apply in batches, each in one transaction, cut after a file with an `.after.sql` (see [The record of migrations](#the-record-of-migrations)), and, with a snapshot, after the last pending file that states the framework's model, such as a `--custom --record-config` rename, so the framework's steps go on from what it made; those steps and the files after that one apply in one transaction, each `.after.sql` among them once it commits. A database an earlier version migrated keeps its record in `public.schema_migrations`, which `migrate` copies over the first time; a `public.schema_migrations` of another migration tool, without Protobase's `name` and `applied_at` columns, is never read or written. Everything runs in a transaction by default, and a file's `.after.sql` is the way out of it: a file with a statement that would begin, end or split its transaction (`BEGIN`, `COMMIT`, `ROLLBACK`, `SAVEPOINT`) or cannot run in one (`create index concurrently`) is refused as it runs, naming the file, and a refused or failing file leaves the database as its batch found it. The runtime reads the database's record of migrations once at startup, without comparing its tables, and refuses to start on a database behind it (see [The record of migrations](#the-record-of-migrations)). [`protobase migration`](/reference/cli/#migration) records in the snapshot what the config's features need of the framework's schema, so the app's migrations keep their own numbering, and [a self-hosted image](#a-self-hosted-image) runs `migrate` as a step of its own before the app starts. A host that serves a bundle on a newer release's runtime first runs `migrate <bundle>` on the runtime of the bundle's own release, as the newer one refuses it, then the newer runtime's [`migrate-release <bundle>`](/reference/cli/#release-steps), which brings the database to that release's own schema steps, and only then serves the bundle there.

### The record of migrations

`migrate` records the framework's steps it applies in `migrations.history`, in a row with the snapshot's `endsAt.id`, the name `protobase <version>`, the model and what the snapshot decided, which the next `migrate` goes on from; what cannot run in a transaction runs once that commits, and a stopped run finishes it. Every migration file Protobase writes, such as one of [`migration --custom`](/reference/cli/#migration), ends with the statement that records it there too, so the file records itself whichever runner applies it. The row holds the file's id, from its first line, its number and name, the version of Protobase that wrote it, the model of what the runtime reads once it is applied with that model's hash, every name it makes, whether it is additive, so older code still runs on the database, the hash of its text without that last statement and with LF line endings, and when it was applied and completed. A row that states the framework's model, such as that of the framework's own steps `migrate` applies from `protobase.snapshot.json`, also holds `decisions`, what the snapshot decided; the row of those steps holds `after_sql` too, what runs once its transaction commits, and a model read back from the record is compared by its content, as Postgres keeps an object's keys in an order of its own. A file written by hand with [`migration --custom`](/reference/cli/#migration) leaves its hash and whether it is additive to `migrate`, which fills them from the finished text; a project's own runner leaves them empty, and an empty additive counts as not additive. `migrate` finds the files to apply by their id as well as their name, so a renamed file is not applied twice.

A file may have an `.after.sql` beside it, such as `007_indexes.after.sql` beside `007_indexes.sql`, for statements that cannot run in a transaction, such as `create index concurrently if not exists`. It is the way out of the transaction every file runs in. `migrate` runs it once the file's batch commits, one statement at a time, each ending with a semicolon at the end of a line, then marks the file complete. A run that stops before then, killed or failing, leaves the file applied but not complete, and the next `migrate` finishes it first; an index it left invalid is dropped and built again. While the framework's steps are pending, the files after the last that states the framework's model share their transaction, so each of their `.after.sql` runs once all of them commit, so a later file among them cannot rely on what an earlier one's `.after.sql` does: it cannot use an index that one builds until the next `migrate`, and one that renames or drops what that one indexes leaves it failing. The next `migrate` reads an unfinished `.after.sql` from its file again, so such a one is fixed by changing it to match. A project's own runner skips `.after.sql` files.

The server reads the record once at startup, with the model it builds from the config and its code: the sign-in store with sign-in on, and each built-in schema that is a module with numbered steps, such as the [jobs schema](/reference/jobs/#the-jobs-schema), when the app needs it. It compares each part on its own, leaving out a part of the record it does not read, such as a schema a newer version needs, and starts when a row records every part as it reads it and no migration after that row is not additive, as when a deploy is rolled back to the version before. It refuses when the database lacks something it reads or has it at an older step, naming the sign-in module or the schema and its step, the version the database matches and its own, and the two ways out: `protobase migrate --plan` and `protobase migrate`, or running the version the database matches:

```
The database is behind Protobase 0.128.0, so the server will not start: the auth store's passkeys module is at step 1 (passkeys), and this version needs step 2 (rp_id_index). To bring the database up to 0.128.0, run `protobase migrate --plan` to see the migrations it will apply, then `protobase migrate`. Or run Protobase 0.127.5, the version the database matches.
```

It refuses as well on a database ahead of it by a migration that is not additive after the newest one recording the model it reads, saying that rolling back to it is blocked and naming the version the database matches, while a unique index of an `.after.sql` is still building, and on a database that records no migration while the app reads the sign-in store or a schema module, such as one migrated before this record: [`protobase migration baseline`](/reference/cli/#migration) then writes the file that records a store whose tables are there already or a schema an earlier version's migration made. An unfinished plain index does not keep it from starting. The server never migrates the database itself, and never turns a feature off because its tables are missing. Besides the record, with the built-in assistant it checks what the database has given the [query role](/reference/assistant/#the-built-in-backend), which a migration cannot promise. <gap>A migration that breaks older code without changing the model the record holds, such as a hand-written rename of a resource's column, cannot stop the version before from starting because recording the app's own release in `migrations.history` is not implemented.</gap>

### Test the version that serves on the new schema

<gap>The workflow cannot find the version that serves by itself because recording the app's deployed release is not implemented.</gap>

While a deploy migrates, the version that serves now keeps running on the new schema until the new one takes over. This workflow applies a branch's migrations to an empty Postgres 18 and runs the tests of the version that serves now, checked out with its own packages, against that database through `DATABASE_URL`. A failing test names what the version before needs and the branch's migrations take, such as a column they drop. It checks what the app's tests read from the database, so it proves as much as those tests open. Run it from the Actions tab, giving the tag, branch or commit that serves; add `pull_request:` under `on:` to run it on every pull request, against the branch it merges into. A migration marked `-- protobase:breaks-older-code` is expected to fail it, since the version before refuses to start on it, but it does so only through a test that starts that version's server or reads what the migration changed: tests that do neither still pass.

Save it as `.github/workflows/older-code.yml` on your default branch, since the Actions tab runs only workflows found there. An app started from a preset already has it.

```yaml
name: older-code
on:
  workflow_dispatch:
    inputs:
      previous:
        description: The tag, branch or commit that serves now
        default: main
jobs:
  older-code:
    runs-on: ubuntu-latest
    services:
      postgres:
        image: postgres:18
        env:
          POSTGRES_USER: app
          POSTGRES_PASSWORD: app
          POSTGRES_DB: app
        ports:
          - 5432:5432
        options: --init --health-cmd "pg_isready -U app -d app" --health-interval 2s --health-retries 30
    env:
      DATABASE_URL: postgres://app:app@localhost:5432/app
      PREVIOUS: ${{ inputs.previous || github.base_ref || 'main' }}
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - uses: oven-sh/setup-bun@v2
      # This branch's migrations, the app's and the auth schema's, on an empty database.
      - run: bun install --frozen-lockfile
      - run: bun run db:migrate
      # The version that serves now, with its own packages, and its tests on that database.
      - run: |
          commit=$(git rev-parse --verify --quiet "origin/$PREVIOUS^{commit}" || git rev-parse --verify "$PREVIOUS^{commit}")
          git worktree add --detach "$RUNNER_TEMP/previous" "$commit"
      - working-directory: ${{ runner.temp }}/previous
        run: bun install --frozen-lockfile && bun run test
```

## Images

Every release pushes two public images to GitHub's registry, for `linux/amd64` and `linux/arm64`, tagged with its version:

| Image | What it holds |
| --- | --- |
| `ghcr.io/prototeamhq/protobase:<version>` | the serve runtime, compiled with Bun into `/opt/protobase/protobase-serve`, which serves the API of the bundle mounted at `/app` (and, given the folder, its app too, see [a self-hosted image](#a-self-hosted-image)); the release's prebuilt admin app at `/opt/protobase/shell`, which a host may serve instead of [the bundle's copy](/reference/cli/#the-manifest), for the paths its own `protobase.shell.json` names; [sharp](/reference/cli/#sharp) in `/node_modules`; Bun for its healthcheck on `/health`, and the C++ runtime native add-ons link. It runs as `nonroot` (65532) and writes nothing, so it runs with a read-only root filesystem |
| `ghcr.io/prototeamhq/protobase-dev:<version>` | Bun, the `protobase` command of that version installed globally (in `/opt/protobase/cli`, on `PATH`), and the presets at `/opt/protobase/presets/<name>` (`erp`, `property-portal`, `real-estate`, `scratch`), with the dependencies they share, `@protobase/modules` and `@protobase/types` installed in `/workspace`, Bun's cache in `/opt/bun-cache`, and sharp in `/node_modules` for an app in any folder. An app in or below `/workspace` that uses the official modules without listing `@protobase/modules` gets those of the image's version. The global `protobase` builds a bundled project with nothing installed and hands a locked one over to the CLI it installed (see [Bundled and locked projects](/reference/versioning/#bundled-and-locked-projects)). It has no Node: the presets' scripts and the `protobase` command run on Bun. It runs as `bun` (1000) |

```sh
docker run -v "$PWD/dist:/app:ro" -p 127.0.0.1:8787:8787 -e DATABASE_URL -e PROTOBASE_URL -e PROTOBASE_SECRET ghcr.io/prototeamhq/protobase:"$VERSION"   # the version of the @protobase/cli that built dist/
```

In `protobase-dev`, copy a preset into `/workspace` and `bun install --frozen-lockfile` has nothing to do; installed anywhere else, it comes from the cache, without the network. So does an app that lists only `@protobase/types` at the image's version. The image sets `BUN_OPTIONS=--backend=copyfile`, as Bun's default of hardlinking the cache's files is slow in a container; keep that flag if you set `BUN_OPTIONS` yourself.

The Dockerfiles are `docker/protobase/Dockerfile` and `docker/protobase-dev/Dockerfile`. To build them from a clone, at the version in `package.json` (whose `@protobase` packages must be on npm: the serve runtime and the shell come from `@protobase/cli` and `@protobase/ui` installed from npm, and the presets' `bun.lock` files resolve the packages there):

```sh
bun run images:context    # dist/images/protobase and dist/images/protobase-dev
docker build -f docker/protobase/Dockerfile -t protobase dist/images/protobase
docker build -f docker/protobase-dev/Dockerfile --build-arg PROTOBASE_VERSION="$(bun -p "require('./package.json').version")" -t protobase-dev dist/images/protobase-dev
```

## A self-hosted image

A product built on Protobase ships to self-hosters as one image: the runtime image with the bundle inside. Build the bundle with `protobase build --bun`, then:

```dockerfile
# The runtime of the @protobase/cli version that built dist/: docker build --build-arg VERSION=<that version> .
ARG VERSION
FROM ghcr.io/prototeamhq/protobase:${VERSION}
COPY dist /app
CMD ["/app"]
```

The image includes these commands:

- `/app` serves the admin app and its API.
- `migrate /app` applies the bundle's pending migrations and the framework's steps its snapshot records. It loads the bundle's config for their names, which imports the resources' modules and `auth/hooks.ts`, so it needs `DATABASE_URL` and whatever those modules need when they load, and the environment that turns on the modules the snapshot records, such as `PROTOBASE_ASSISTANT_API_KEY` for the built-in assistant.
- `call /app users.create` [adds a user](#add-a-user) from JSON on stdin.
- `create-admin /app <email>` creates an admin, with `--generate-password` (printed once) or `--password-stdin`. It refuses a schema that is behind.
- `token /app <email>` prints a bearer token for an existing user with the same options as [`protobase token`](/reference/cli/#token).

### Compose template

Two files next to `compose.yaml` hold the settings. `.env`, which compose reads itself:

```sh
APP_VERSION=1.0.0
POSTGRES_PASSWORD=...   # openssl rand -hex 24
APP_DB_PASSWORD=...     # openssl rand -hex 24
```

`app.env`, the app's own settings:

```sh
PROTOBASE_SECRET=...                  # openssl rand -base64 32
PROTOBASE_URL=http://localhost:8787
PROTOBASE_TRUSTED_PROXIES=172.30.87.1
PROTOBASE_REALTIME_RELAY_ENABLED=true
PROTOBASE_REALTIME_RELAY_URL=http://relay:4000
PROTOBASE_REALTIME_RELAY_APP=app
PROTOBASE_REALTIME_RELAY_SOCKET_URL=ws://localhost:4000/socket
PROTOBASE_REALTIME_RELAY_API_KEY=...      # openssl rand -hex 24
PROTOBASE_REALTIME_RELAY_TICKET_KEY=...   # openssl rand -hex 24
```

`PROTOBASE_URL` is the address the browser opens, exactly: sign-in from `http://127.0.0.1:8787` is refused as another origin. `PROTOBASE_TRUSTED_PROXIES` is the compose network's gateway, which every connection through the published port comes from, a reverse proxy's included; trusting it lets the sign-in limits count each client by the proxy's `X-Forwarded-For` (see [Client addresses](/reference/auth/#client-addresses)). Add the app's other variables to `app.env` too.

The [realtime relay](/reference/realtime-relay/) and its changes service, [protobase-changes](https://github.com/PrototeamHQ/protobase-changes), keep the pages people have open [live](/reference/live/); without them, pages read what they show again every 30 seconds. They take three more files beside `compose.yaml`, written from the project's source with `app.env`'s variables set:

- `relay-apps.json`, the relay's apps file: `{ "apps": [<entry>], "changes": [{ "id": "changes", "url": "ws://changes:4100/relay", "key_file": "/run/secrets/relay_key" }] }`, where `<entry>` is what [`protobase relay app`](/reference/cli/#relay-app) prints, with `"changes": "changes"` and `"limits": { "connections": 1000, "channels_per_ticket": 200, "request_bytes": 1048576 }` added;
- `changes.key`, what [`protobase relay changes-key`](/reference/cli/#relay-changes-key) prints, with which protobase-changes opens the app's live tokens;
- `relay.key`, the key the relay connects to protobase-changes with: `openssl rand -base64 32 | tr '+/' '-_' | tr -d '='`.

Compose mounts these files as they are, and the relay runs as a user of its own, so they must be readable by others (`chmod 644`): keep the folder that holds them and `.env` closed to other people instead (`chmod 700`). The entry's `origins` hold the origin of `PROTOBASE_URL`, the only address the relay allows pages from, so write `relay-apps.json` again whenever `PROTOBASE_URL` changes and recreate the relay with it, `docker compose up -d --force-recreate --no-deps relay`. `PROTOBASE_REALTIME_RELAY_SOCKET_URL` points pages at the relay's own port while only this machine opens the app; once a reverse proxy is in front, remove it, and have the proxy pass `/api/realtime/socket/` to `127.0.0.1:4000/socket/` (see [Behind a reverse proxy](/reference/realtime-relay/#behind-a-reverse-proxy)): the relay's port stays published on `127.0.0.1` for a proxy on the host, and only a proxy inside the compose network, which reaches `relay:4000`, lets it go.

```yaml
services:
  postgres:
    image: postgres:18
    restart: unless-stopped
    # Logical replication, which protobase-changes follows.
    command: postgres -c wal_level=logical
    environment:
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:?set it in .env}
      APP_DB_PASSWORD: ${APP_DB_PASSWORD:?set it in .env}
    configs:
      - source: app-database
        target: /docker-entrypoint-initdb.d/app-database.sql
    volumes:
      - db:/var/lib/postgresql
    init: true
    healthcheck:
      test: ["CMD", "pg_isready", "-h", "127.0.0.1", "-U", "app", "-d", "app"]
      interval: 2s
      retries: 30

  migrate:
    image: ghcr.io/example/my-app:${APP_VERSION:?set it in .env}
    command: ["migrate", "/app"]
    env_file: app.env
    environment:
      DATABASE_URL: postgres://app:${APP_DB_PASSWORD:?set it in .env}@postgres:5432/app
    depends_on:
      postgres:
        condition: service_healthy

  app:
    image: ghcr.io/example/my-app:${APP_VERSION:?set it in .env}
    restart: unless-stopped
    env_file: app.env
    environment:
      DATABASE_URL: postgres://app:${APP_DB_PASSWORD:?set it in .env}@postgres:5432/app
    ports:
      - "127.0.0.1:8787:8787"
    depends_on:
      migrate:
        condition: service_completed_successfully

  changes-migrate:
    <<: &changes
      image: protobase-changes:0.1.15
      build:
        dockerfile_inline: |
          FROM debian:trixie-slim
          ARG TARGETARCH
          ADD --chmod=0755 https://github.com/PrototeamHQ/protobase-changes/releases/download/v0.1.15/protobase-changes-linux-$${TARGETARCH} /usr/local/bin/protobase-changes
          ENTRYPOINT ["/usr/local/bin/protobase-changes", "--config", "/etc/protobase-changes/changes.json"]
      configs:
        - source: changes
          target: /etc/protobase-changes/changes.json
      secrets: [changes_key, relay_key]
    command: ["--migrate"]
    depends_on:
      postgres:
        condition: service_healthy

  changes:
    <<: *changes
    restart: unless-stopped
    depends_on:
      changes-migrate:
        condition: service_completed_successfully

  relay:
    image: ghcr.io/prototeamhq/protobase-realtime:0.2.1
    restart: unless-stopped
    environment:
      PROTOBASE_REALTIME_APPS_FILE: /run/secrets/relay_apps
    secrets: [relay_apps, relay_key]
    ports:
      - "127.0.0.1:4000:4000"
    depends_on: [changes]

configs:
  app-database:
    content: |
      \getenv app_password APP_DB_PASSWORD
      create role app login replication password :'app_password';
      create database app owner app;
      \connect app
      create publication protobase_changes for all tables with (publish_generated_columns = stored);
  changes:
    content: |
      { "listen": ":4100", "apps": [{ "name": "app", "database_url": "postgres://app:${APP_DB_PASSWORD:?set it in .env}@postgres:5432/app",
        "slot": "protobase_changes", "publication": "protobase_changes", "tail_transactions": 10000, "issuer": "app",
        "key_files": ["/run/secrets/changes_key"], "relay_key_files": ["/run/secrets/relay_key"] }] }

secrets:
  relay_apps:
    file: relay-apps.json
  changes_key:
    file: changes.key
  relay_key:
    file: relay.key

volumes:
  db:

networks:
  default:
    ipam:
      config:
        - subnet: 172.30.87.0/24
          gateway: 172.30.87.1
```

`docker compose up -d` starts Postgres, runs `migrate` once and starts the app only when it succeeded, and runs protobase-changes' own migration, `changes.revocations` among it, before protobase-changes and the relay start. Postgres has logical replication on and a publication of every table, `protobase_changes`, which protobase-changes follows through its replication slot as `app`, a role with `REPLICATION`; Postgres refuses an update or delete on a table without a primary key or replica identity once the publication is there. The app and `migrate` read `app.env`, as the config `migrate` loads may need the app's settings, and connect as `app`, which owns its database but is no superuser (see the [assistant](/reference/assistant/) on why that matters); the superuser's password stays in `.env` and the `postgres` service. Postgres runs the init file only on an empty volume. `configs` with `content` needs a recent Compose v2 (tested with 2.39.4). The network's addresses are fixed so that `app.env` can name its gateway: if `172.30.87.0/24` is taken on the host, `up` stops with "Pool overlaps", so pick another range and change the gateway in `app.env` to match.

### Local only by default

The template publishes the app on `127.0.0.1:8787` only, so only the machine running it can open `http://localhost:8787`, and it speaks plain HTTP. To try it on a remote server, tunnel it with `ssh -L 8787:localhost:8787 -L 4000:localhost:4000 <server>`, the relay's port too, which `PROTOBASE_REALTIME_RELAY_SOCKET_URL` points pages at, and open `http://localhost:8787` on your own machine.

Before other machines may reach it, put HTTPS in front: a reverse proxy on the host that forwards to `127.0.0.1:8787`, such as Caddy with this Caddyfile, which gets the certificate itself and adds the client's address to `X-Forwarded-For`:

```
app.example.com {
  reverse_proxy 127.0.0.1:8787
}
```

Then set `PROTOBASE_URL=https://app.example.com` in `app.env`, remove `PROTOBASE_REALTIME_RELAY_SOCKET_URL` and pass the relay's socket through the proxy as [above](#compose-template), write `relay-apps.json` again for the new origin, and run `docker compose up -d` and `docker compose up -d --force-recreate --no-deps relay` to apply it. Only then are the session cookies `Secure` and passwords and codes encrypted on the way. Another proxy must also append the client's address to `X-Forwarded-For` (see [Client addresses](/reference/auth/#client-addresses)), or every visitor shares one sign-in limit. Do not change the port to `8787:8787`: that publishes plain HTTP on every interface, ahead of host firewall rules such as ufw. On Docker Engine older than 28.0, hosts on the same local network can still reach a port published to `127.0.0.1`, so use 28.0 or newer.

### First admin

```sh
docker compose run --rm --no-deps app create-admin /app you@example.com --generate-password
```

Then open the address in `PROTOBASE_URL` and sign in with that email and the printed password: `https://app.example.com` once the proxy is in front, `http://localhost:8787` (or the SSH tunnel) only while `PROTOBASE_URL` is still `http://localhost:8787`, since sign-in from any other address is refused as another origin. `--no-deps` keeps compose from running `migrate` first, which during an upgrade would migrate under the old version while it serves; use it with every `docker compose run … app`. Where container logs leave the host, pass the password on stdin instead: `docker compose run --rm --no-deps -T app create-admin /app you@example.com --password-stdin < password.txt`.

### Add a user

Run the image's executable in the running app container. For example, to add a user who signs in by emailed code in an app with a default role, run this from the host.

```sh
printf '%s\n' '{"email":"reader@example.com"}' |
  docker compose exec -T app /opt/protobase/protobase-serve call /app users.create
```

The command uses the app's environment and database. It exits after writing one JSON answer and leaves the server running. If the answer has `"code":"role_required"`, send the request again with `role` set to one of the returned `roles`. See [Call a bundle operation](/reference/cli/#call-a-bundle-operation) for password options and the answer types.

### Issue a bearer token

```sh
docker compose exec -T app /opt/protobase/protobase-serve token /app you@example.com --ttl 15m --verified-only
```

The command prints the token to stdout. Use it as a bearer token for the app's API or configure it in an MCP client when the app has [MCP enabled](/reference/mcp/#using-a-cli-token).

### Upgrade

```sh
# set APP_VERSION in .env to the new version
docker compose pull --ignore-buildable
docker compose stop app          # the old version stops, so nothing writes
docker compose exec -T postgres pg_dump -U app app > backup.sql
docker compose run --rm migrate
docker compose run --rm changes-migrate
docker compose up -d
```

Stop any `protobase worker` processes before the backup too.

An install of a template from before the relay takes the template's new services, configs and secrets in `compose.yaml`, its three files and its lines in `app.env` first. Its volume then lacks what the init file gives only an empty one, so once, after `migrate` and before `changes-migrate`, restart Postgres with logical replication and give `app` `REPLICATION` and the publication, as the superuser:

```sh
docker compose up -d postgres    # recreated with wal_level=logical
docker compose exec -T postgres psql -U postgres -d app -c 'alter role app replication' -c 'create publication protobase_changes for all tables with (publish_generated_columns = stored)'
```

When a migration fails, `migrate` exits with an error and rolls back the transaction it was in, so the schema is unchanged unless a batch before it committed, or the failure was an `.after.sql`, which runs once its transaction commits; the next `migrate` goes on from there. Set `APP_VERSION` back and `docker compose start app` brings the old version back on it, which refuses to start when what committed breaks it or an `.after.sql` is left unfinished: then fix the file and run `migrate` again, or restore the backup. A plain `docker compose up -d` with the new version also stops the old one before `migrate`, but after a failure nothing serves until `APP_VERSION` is set back and `up -d` runs again. Going back after a migration that succeeded needs the backup.

## Protobase Cloud

An app on Protobase Cloud whose code is on GitHub follows one branch of its repository, the default branch unless the app was linked to another. A push to that branch deploys it; nothing else does, and a change on another branch, a tag or a pull request deploys nothing.

1. Protobase Cloud builds the branch's newest commit. While a build runs, later pushes wait, and the next build takes the newest commit then, so quick pushes give one build.
2. The build installs the packages with `bun install --frozen-lockfile` and runs `protobase build`. It runs neither the project's typecheck nor its tests.
3. The deploy stops the app's writes, then runs the project's `db:migrate`, the auth schema's migration and `protobase doctor --env DATABASE_URL` in one database transaction, which commits only when all of them pass. Pages keep reading meanwhile; a write, sign-in included, answers that the app is being updated.
4. Writes come back, the new version starts on its own and must answer `/health` with its startup checks, and only then does the app switch to it.

When a step fails, the previous version keeps serving on the database as it was, except after a failed start, which comes after the migrations committed: they stay applied. Each build reports on GitHub as the check run `Protobase deploy` on the commit it built, with the step that failed and the end of its output. A commit whose build failed is not built again: the fix is a new push.

Since the deploy runs neither the typecheck nor the tests, and refuses what `doctor` refuses, check a change before pushing it: the project's typecheck and tests, `protobase build`, and `protobase doctor --env DATABASE_URL` on a database with the migrations applied, which also runs the server's [startup checks](/reference/cli/#doctor). Without a database, `protobase doctor --without-database` answers what the config and the migrations alone tell, such as a relation to an undeclared resource, a sort by a field that is not sortable or a resource with events whose triggers no migration creates, and lists the checks it skipped, those of the tables, columns, keys and indexes and the rest of the startup checks ([what runs where](/reference/cli/#doctor)). On GitHub, [the check action](#check-a-change-before-it-merges) runs them all on every pull request. The migrations run in one transaction, so a statement Postgres refuses in one, such as `create index concurrently`, fails the deploy. Protobase Cloud also pushes to the branch itself, for an update of the app's Protobase packages, so pull before pushing.

### Check a change before it merges

Protobase's check action runs those checks on every pull request in one step of the app's GitHub workflow:

```yaml
name: check
on: pull_request
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: PrototeamHQ/protobase/actions/check@main
```

It installs Bun and the app's packages with `bun install --frozen-lockfile`, those of every platform, as the build needs for [native packages](/reference/cli/#native-packages), then runs the app's `typecheck` and `test` scripts and `protobase build`. It then starts a fresh Postgres 18 of its own in Docker, with a role that is no superuser and may only create in its own database, as a hosted app's is, and runs the app's `db:migrate` (`protobase migrate` without one), which applies Protobase's own steps that `protobase.snapshot.json` records, the auth schema's among them, and `protobase doctor`. An app with neither `db/migrations/*.sql` nor a `db:migrate` script brings a database of its own, which a fresh one cannot stand for: for it the action starts no Postgres, skips those migration steps with a notice and runs `protobase doctor --without-database`, which lists the checks only a database answers. Every `protobase` command is the app's own installed CLI, so the checks are those of the version the app deploys with. Each step's output is a group of its own in the log, and the first that fails stops the check with an error naming it, which the action's `failed` output holds too. A script the app does not have is skipped with a notice. The workflow declares no database service and needs no secrets: doctor does not check the [model key](/reference/ai/#the-model) of AI fields, which belongs to the deploy's environment.

- `working-directory`: the app's folder, for an app that is not at the root of its repository.
- `bun-version`: the Bun to install, `latest` by default.

The action needs a Linux runner with Docker, such as `ubuntu-latest`, for an app with migrations. `@main` follows the action as it changes; a release tag, such as `@v0.99.9`, pins it.

[`protobase skill install`](/reference/cli/#skill) writes the `protobase-cloud` agent skill into the project, with how to check that a change went live and why a deploy failed, step by step.
