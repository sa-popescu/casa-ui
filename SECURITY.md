# Security policy

Casa UI is a dashboard on top of Home Assistant. It is not a certified alarm,
security or safety system, and Home Assistant remains the final authority for
identity, permissions and commands.

## Supported versions

Security fixes go into the latest release. Before reporting, check that the
problem still happens there.

## Reporting a vulnerability

Do not open a public issue for a vulnerability, and never post tokens, PINs,
private addresses or data from your home.

Use Security, Report a vulnerability in this GitHub repository, and include:

- the Casa UI and Home Assistant versions;
- how Casa UI was installed (HACS, the release zip, or from source);
- the impact and what an attacker needs;
- the shortest steps that reproduce it;
- a fix, if you have one in mind;
- logs with tokens, PINs, addresses, names and identifiers removed.

You should get an answer within a week. Status, fix and disclosure are agreed
privately. There is no bounty.

## What is in scope

Reports are most useful when they involve:

- getting around Home Assistant's roles, or Casa UI's checks for owners and
  administrators;
- a token, PIN, passkey or other sensitive data leaking;
- a command running without the confirmation or permission it needs;
- injection, cross site scripting, unsafe URLs, or panel bridge messages that
  pass without being checked;
- secrets ending up in backups, error reports or diagnostics.

Rate limits and activity records kept in the browser are conveniences, not
server side controls. The full model is in
[Security and privacy](docs/security-and-privacy.md).
