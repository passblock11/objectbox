# Security policy

ObjectBox stores people's private files, so security reports are taken seriously.

## Reporting a vulnerability

**Please do not open a public issue for security problems.** Use GitHub's private
[security advisory](../../security/advisories/new) form on this repository instead, and include:

- what you found and why it matters,
- steps or a proof of concept to reproduce it,
- the version / commit you tested.

You will get an acknowledgement as soon as possible, and credit in the fix notes if you want it.

## Scope notes

- The encryption key (`MASTER_KEY`) and `.env` are the operator's responsibility. Keep them out of version control and back them up offline.
- Running ObjectBox over plain HTTP on an untrusted network is not supported. Use HTTPS (see the README).
