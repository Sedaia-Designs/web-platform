# Security policy

## Reporting a vulnerability

Email [security@sedaia-designs.org](mailto:security@sedaia-designs.org) to report a security issue in any Sedaia Designs or Sakura Sedaia project or domain, not only this repository. Don't open a public issue or pull request for it, and don't share it publicly before it's fixed.

Include in your report:

- What the issue is and what an attacker could do with it
- The affected project, domain, site or API route
- The steps to reproduce it, with any proof of concept
- Your name or handle, if you'd like credit once it's fixed

## No bug bounty

There is no bug bounty and no payment for reports. Sedaia Designs is a small, independent operation without the funds for one. Reports are still welcome and appreciated, and you'll be credited once the issue is fixed if you'd like.

## Scope

The address takes reports for every project and domain of Sedaia Designs and Sakura Sedaia, including `sedaia-designs.org`, `sakura-sedaia.com` and their subdomains, and the plugins and other downloadable programs. Name the project or domain in your report.

This repository holds the code for these services:

| Service                | Address                      |
| ---------------------- | ---------------------------- |
| Sedaia Designs website | `www.sedaia-designs.org`     |
| Documentation site     | `docs.sedaia-designs.org`    |
| Public API             | `api.sedaia-designs.org`     |
| Admin panel            | `admin.sedaia-designs.org`   |
| Uptime monitor         | `monitor.sedaia-designs.org` |
| Image CDN              | `assets.sedaia-designs.org`  |
| Portfolio              | `www.sakura-sedaia.com`      |

Only the current deployments are supported. Fixes go to `main` and are deployed from there, so retired code (the Ktor API and the original SolidJS apps, kept in Git history and `archive/`) doesn't receive them.

## Testing

When you look for a vulnerability, don't:

- Access, change or delete data that isn't yours
- Degrade any service, including the Forgejo server at `git.sedaia-designs.org`, for example with load, scanning or denial-of-service testing
- Use social engineering, phishing or physical attacks
- Test the third-party platforms the services run on (Cloudflare, Vercel, Neon); report those platforms' issues to them

## Contributions

This repository doesn't accept external contributions; see [CONTRIBUTING.md](../CONTRIBUTING.md). Security reports are the exception.
