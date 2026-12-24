# Quell Feed server

Keeps feeds, reading list and read state the same on every device. It also offers one AI key
to everyone who uses it, keeps the pages saved with the browser extension, and serves the app
as a website. The app works without it.

One container, one file with settings, SQLite. It needs about 250 MB of memory.

## Start

```bash
cp .env.example .env
docker compose up -d
docker compose logs quell | grep -A3 "admin user"
```

The last command shows the first admin's password. The admin interface is at `/_/admin/`,
the user name is `admin@localhost`. Change the password there.

Without a published image, or for your own changes: `docker compose up -d --build`.

The container listens on `127.0.0.1:4000` only. Put a reverse proxy with HTTPS in front of it
(Caddy, Traefik, nginx) and set `PUBLIC_URL` to the address people use.

## Who gets in

`SIGNUP` in `.env` decides, and can be changed at any time followed by `docker compose up -d`:

| | Register | Then |
|---|---|---|
| `closed` (default) | nobody | You create accounts in the admin interface under *Users*. |
| `approval` | anyone | They confirm their address, sign in and wait. In the admin interface, open the table `access`, find the e-mail address and set `approved` to 1. |
| `open` | anyone | They confirm their address and can start. |

`approval` and `open` need a mail server (`SMTP_…`), because addresses are confirmed by
e-mail. "Forgot password" needs it as well.

Setting `approved` back to 0 locks a person out within seconds. Deleting the user deletes
everything of theirs.

## AI

With `AI_API_KEY` set, everyone who is let in can summarize and translate on your key.
`AI_DAILY_LIMIT` caps the requests per person and day (UTC). The key, the address and the
model never reach the app. Set a spending limit at your provider all the same.

## Saved pages

The extension stores the text its user saw, so it can be read on the phone even if the page
is behind a login. By default these are files in the volume. To put them into S3, fill in the
`S3_…` lines. `COMPOSE_PROFILES=s3` starts [Silo](https://silo.pgsty.com/), a small
S3 server, next to the app; any other S3 works too. Existing files do not move by themselves.

## Backup

Everything is in the volume `quell`: the database in `data/`, saved pages in `uploads/`, the
keys for logins in `secrets/`. Stop the container for a moment while copying it.

## What it is made of

[TrailBase](https://trailbase.io/) (one binary, SQLite) brings accounts, e-mails, files and
the admin interface. Ours is only what is in this folder:

```
guest/          a WebAssembly module in Rust that runs inside TrailBase
  access.rs     who may use the server
  library.rs    the sync: rows with a revision, so nobody overwrites what they have not seen
  ai.rs         passes AI requests on, piece by piece
  fetch.rs      fetches feeds and articles for the web app
  guard.rs      … but never from the network the server stands in
migrations/     the tables
entrypoint.sh   turns the environment into TrailBase's configuration
tests/          against the real server
```

TrailBase calls itself alpha, which is why its version is pinned in two places that have to
match: `Dockerfile` and `guest/Cargo.toml`. Run the tests before raising it. TrailBase is
licensed under OSL-3.0, Silo under AGPL-3.0; both run unmodified.

**Known limit of the page fetcher.** It refuses private addresses, checks every redirect and
resolves names before fetching. Between that check and the request a hostile DNS server could
still change its answer. Only people you have let in can use the fetcher, but do not run the
server in a network where an unprotected service would do harm.

## Tests

They start real servers, with stand-ins for the mail server, the AI provider and the web.

```bash
docker build -f apps/server/Dockerfile -t quell-feed-server:test .
SERVER_IMAGE=quell-feed-server:test npm run test:server
```

Without a container, for quick changes to the module: put the `trail` binary of the pinned
[release](https://github.com/trailbaseio/trailbase/releases) into `apps/server/.cache/`, and
next to it, as `auth_ui.wasm`, the file
`/app/traildepot/wasm/trailbase_auth_ui_component.wasm` from its container image. Then run `npm run build:guest -w @quell-feed/server`, `npm run build:web` and
`npm run test:server`. The Silo test needs Docker either way.
