# Reporting a security or privacy problem

If you find a problem that could expose people, private data or credentials, keep the details out of public issues, discussions and pull requests.

- On GitHub, [report a vulnerability privately](https://github.com/CodeSarthak/trainradar/security/advisories/new) under **Security**.
- If private reporting is unavailable, ask [Sarthak Aggarwal](https://x.com/_sarthak4) for a private contact channel. Send only a request to talk. Do not send sensitive details on a public timeline.

In a private report, describe the affected version or commit, expected behaviour, observed impact and a minimal example that uses synthetic data. Remove secrets, cookies, precise personal locations, tickets, contact details and passenger records. Use your own local checkout and fixtures. Avoid testing on other visitors or third-party providers.

TrainRadar runs in the browser. Everything in `public/`, the generated website and variables prefixed with `VITE_` can be read by visitors. Keep credentials out of all three. If a credential was exposed, revoke or rotate it with its provider before sharing a redacted report.

For a normal timetable, map or photo correction, follow [the contribution guide](CONTRIBUTING.md).
