# Contributing to ObjectBox

Thanks for helping! Bug reports, ideas and pull requests are all welcome.

## Ground rules

- **Security first.** Anything that touches auth, sessions, encryption, the IP gate or file serving needs extra care. Explain the reasoning in the PR.
- **Never change the on-disk format casually.** The key-derivation labels in `backend/src/crypto.ts` and the record layout must stay stable, or existing installs lose their files.
- Keep changes focused; one topic per PR.

## Local setup

```bash
cd backend && npm ci && MASTER_KEY=$(openssl rand -hex 32) SETUP_TOKEN=dev npm run dev
cd web && npm ci && npm run dev
```

## Before you open a PR

```bash
cd backend && npx tsc --noEmit -p .
cd web     && npx tsc --noEmit && npx next build
```

CI runs the same checks. Please do not commit `.env`, storage folders or real data.

## Reporting bugs

Include your ObjectBox version/commit, how you run it (Docker version, OS, browser) and the relevant `docker compose logs`. For security issues see [SECURITY.md](SECURITY.md).
