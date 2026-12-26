# Security policy

## Reporting a vulnerability

Please report privately. Do not open a public issue.

- Use GitHub's private vulnerability reporting: the **Security** tab of this repository, then **Report a vulnerability**.
- Or email **security@threat-command.com**.

Include what you found, how to reproduce it, and the version or commit. We aim to reply within a week.

## Supported versions

Only the latest release gets security fixes.

## What matters most

The shipped game runs in the browser and, of your own files, reads only the ones you choose. The real attack surface is the **development server** (`npm run dev:game`, `npm run dev:viewer`). It can serve file endpoints (the `devDataPlugin`, the tuning-overlay store, the report store and a QA library) that read and write files on the machine running it. Environment variables turn them on.

**Never expose the dev server beyond localhost or a private network.** Do not forward its ports to the internet or bind it to a public address. A production build served as static files has none of them. `vite preview` serves some of them when those variables are set, so treat it like the dev server.

Reports about the dev server being reachable from untrusted networks are a misuse of the dev tools. Reports about those endpoints being exploitable from a web page you visit while it runs on localhost (for example path traversal or cross-site requests) are in scope.
