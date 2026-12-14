<p align="center">
  <img src="assets/logo.svg" width="112" alt="ObjectBox logo">
</p>

<h1 align="center">ObjectBox</h1>
<p align="center"><b>Self-hosted, encrypted file storage with a Drive-style web panel.</b><br>
Run your own NAS-style file server on any Linux box, old laptop or VPS in about two minutes.</p>

<p align="center">
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-blue"></a>
  <img alt="Docker" src="https://img.shields.io/badge/runs%20on-Docker-2496ED">
  <img alt="Encrypted at rest" src="https://img.shields.io/badge/AES--256--GCM-encrypted%20at%20rest-success">
</p>

---

## Why ObjectBox

- **Yours.** Files live on *your* disk. No account, no telemetry, no cloud.
- **Encrypted at rest.** Every file is AES-256-GCM encrypted with its own derived key. A stolen disk is just noise.
- **Locked to your network.** Every request is IP-checked before it reaches the app (`ALLOWED_IPS`).
- **Fast, huge uploads.** Chunked, parallel, resumable. Thousands of tiny files are batched into a few requests. Folder and drag-and-drop upload, pause / resume / cancel, and automatic resume after a page reload (Chromium over HTTPS).
- **Feels like Dropbox / Google Drive.** Folders, categories, recent, starred, search, grid and list views, multi-select and select-all, drag to move, trash, share links, previews.

## Features

| | |
|---|---|
| **Browse** | Folders, automatic categories (Images, Videos, Audio, Documents, Archives, Apps, Code), recent, starred, search, grid / list, dark & light theme, installable PWA, mobile-first layout |
| **Preview** | Images (including iPhone HEIC), video, audio, PDF, text and code |
| **Upload** | Chunked + parallel, resumable, bulk batching for tiny files, folders and drag-and-drop trees, thumbnails made in the browser, pause / resume / cancel all |
| **Organise** | Multi-select, select all, drag to move, rename, star, zip download, trash with auto-purge |
| **Share** | Public links with optional password, expiry and download limit |
| **Admin** | Multiple users, quotas, audit log, session management, optional TOTP 2FA |
| **Safe** | No public sign-up, scrypt passwords, lockout after repeated failures, CSRF protection, uploaded content can never execute |

## Quick start

Requirements: a Linux machine (or VM) with **Docker** and **Docker Compose v2**, about 1 GB RAM, and some disk.

```bash
git clone https://github.com/passblock11/objectbox.git
cd objectbox
./setup.sh                 # creates .env with fresh secrets, detects your LAN, prepares storage
docker compose up -d --build
```

Open `http://<machine-ip>:8080`, enter the `SETUP_TOKEN` that `setup.sh` printed, and create your admin account.

> **Back up `MASTER_KEY`** (in `.env`) somewhere safe and offline. It encrypts every file; without it your data cannot be recovered.

### Updating

```bash
git pull
docker compose up -d --build
```

Your data stays in `STORAGE_PATH` (default `./storage`) and your settings in `.env`.

## Configuration

All settings live in `.env` (see [`.env.example`](.env.example)).

| Variable | Purpose |
|---|---|
| `MASTER_KEY` | **Required.** 64 hex characters. Encrypts everything. Never change it after uploading files. |
| `SETUP_TOKEN` | **Required for first run.** Lets you create the first admin in the browser. |
| `ALLOWED_IPS` | Comma-separated IPs / CIDRs allowed to reach the app. Everyone else gets 403. |
| `BIND_ADDR`, `HOST_PORT` | Interface and port nginx listens on (default `0.0.0.0:8080`). |
| `COOKIE_SECURE` | `true` when you serve ObjectBox over HTTPS yourself. |
| `STORAGE_PATH` | Host folder for encrypted blobs and the SQLite database. |
| `DEFAULT_QUOTA_GB` | Quota for new users (0 = unlimited). |
| `TRASH_DAYS` | Trash auto-empty delay. |

## HTTPS and remote access

Plain HTTP is fine on a trusted LAN, but passwords then cross the network unencrypted, and some features (automatic upload resume after a reload) need HTTPS. Options:

1. **Tailscale** (recommended for personal use): install it on the server and your devices, then `tailscale serve --bg --https=443 http://localhost:8080`. Add `100.64.0.0/10` to `ALLOWED_IPS`, and set `COOKIE_SECURE=true`.
2. **Cloudflare Tunnel with Cloudflare Access** (public URL on your own domain): create a tunnel to `http://nginx:8081`, protect the hostname with an Access policy, fill the `CF_*` variables in `.env`, then run `docker compose --profile tunnel up -d`. Tunnel traffic is accepted only with a valid Cloudflare Access token.
3. **A reverse proxy you already run** (Caddy, Traefik, nginx): proxy to port 8080 and set `COOKIE_SECURE=true`.

> Quick `*.trycloudflare.com` tunnels (`--profile quick`, `TUNNEL_WITHOUT_ACCESS=true`) are for short tests only. They have no access control in front of the login page, and Chrome may flag those addresses as dangerous.

## Security model

- **Network gate:** nginx asks the backend about *every* request (`auth_request`). Disallowed IPs get 403 before seeing anything. Only nginx publishes a port.
- **Auth:** scrypt password hashes (min. 12 characters), opaque server-side sessions (HttpOnly, SameSite=Strict), lockout after 5 failed logins, rate limits, optional TOTP 2FA, audit log. No public sign-up: the admin creates users.
- **CSRF:** custom header + Origin check on every state-changing request.
- **Encryption at rest:** AES-256-GCM in independent 1 MiB records, per-file key derived with HKDF from `MASTER_KEY`, records bound to file id and position. Thumbnails and 2FA secrets are encrypted too. Range requests (video seeking) work without decrypting whole files.
- **Uploaded content cannot run:** served with `nosniff` and a locked-down CSP, as an attachment unless the type is known-safe.
- **Containers:** read-only filesystem, all capabilities dropped, non-root, `no-new-privileges`.

See [SECURITY.md](SECURITY.md) for how to report a vulnerability.

## Operations

```bash
# forgot a password / lost your authenticator
docker compose exec backend node dist/cli.js reset-password <user> '<new 12+ char password>'
docker compose exec backend node dist/cli.js reset-2fa <user>

# logs
docker compose logs -f backend
```

**Backups:** copy `STORAGE_PATH` **and** keep `MASTER_KEY` separately. Files are useless without the key.

## Architecture

```
browser ──► nginx :8080 ──auth_request──► backend  (IP allow-list)
                │
                ├── /api/*  ► backend  (Fastify + TypeScript, SQLite, encrypted blobs on disk)
                └── /*      ► web      (Next.js + Tailwind)
```

- `backend/`: Fastify 5, built-in `node:sqlite`, zero native dependencies
- `web/`: Next.js 16, React 19, Tailwind 4
- `deploy/nginx.conf`: the only published service

## Development

```bash
# backend (Node >= 22.13)
cd backend && npm ci
MASTER_KEY=$(openssl rand -hex 32) SETUP_TOKEN=dev npm run dev

# web (separate terminal)
cd web && npm ci && npm run dev
```

Please read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.

## License

[MIT](LICENSE)
