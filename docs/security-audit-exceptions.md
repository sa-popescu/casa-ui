# Security audit exception register

Updated: 2026-07-27

There are no active exceptions. `npm run verify` fails on every
`moderate`, `high` or `critical` vulnerability.

## GHSA-qwww-vcr4-c8h2 - React Router RSC Mode CSRF

- Status: **resolved and removed on 2026-07-27**.
- React Router updated to 8.3.0.
- `react-router-dom` removed.
- React and React DOM updated to 19.2.8.
- Minimum runtime fixed at Node 22.22.0 in the project and in CI.
- Declarative imports migrated to `react-router`.
- The automated contract keeps forbidding the Data/Framework/RSC APIs.
- The audit policy no longer contains whitelists or special deadlines.
- TypeScript, unit tests, build, budget, audit and E2E were run with
  Node 22.22.0.

Reference: https://github.com/advisories/GHSA-qwww-vcr4-c8h2
