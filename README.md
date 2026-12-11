# NammaOffice

The public website, staff admin workspace and Opportunities portal run on Next.js with PostgreSQL, persistent media storage and a background worker. Proposal PDFs use the bundled Python renderer.

## Local development

Use Node.js 24, install dependencies with `npm ci`, and follow [the local CMS setup guide](docs/vps-cms.md). `npm run cms:dev` starts the local application and worker. Runtime secrets and development data stay outside Git.

Run `npm test` for unit tests. `npm run cms:verify` exercises the isolated database, production-mode application and browser scenarios; see the setup guide for prerequisites.

## Production and CI

Production runs on Hostinger behind Caddy. The current CMS deployment, preserved production content, data volumes and rollback procedure are documented in [the production launch record](docs/production-cms-launch-2026-12-11.md).

GitHub Actions runs **unit tests and a production build** on pushes and pull requests to `main`. This is verification-only CI: it does not deploy to Hostinger or Vercel. Hostinger releases remain manual, and `vercel.json` disables Vercel Git deployments. Pushing or merging code does not change the live website or database.
