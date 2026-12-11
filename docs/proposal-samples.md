# Staging proposal samples

`scripts/studio/seed-proposal-samples.ts` inserts ten fictional proposals for the existing staging super admin. Every name starts with `SAMPLE ·`, and references use `SAMPLE-2026-001` through `SAMPLE-2026-010` when seeded in 2026. Five await approval, four are approved, and one needs changes. All ten appear in the default proposal list.

The samples contain 14 document versions and 28 actual PDFs: one clean PDF and one watermarked draft preview per version. The existing application still gates clean PDFs by approval and current version. Sample approvals and rejections have explicit sample notes; every imported event and frozen snapshot identifies the sample batch.

| Sample client | Seats | Rate / seat / month | Status | Variation |
| --- | ---: | ---: | --- | --- |
| Kaveri Labs | 5 | ₹6,500 | Pending approval | Startup desks, weekday access, two-month deposit |
| Marudham Studio | 8 | ₹7,200 | Approved | Private cabin, larger desks, design amenities |
| Vaigai Research | 12 | ₹6,200 | Pending approval | Three-month agreement, one-month deposit, quiet calls |
| Blueleaf Support | 24 | ₹6,800 | Approved | 24-hour access; rejected first rate and approved second version |
| Tamarind Analytics | 40 | ₹6,400 | Approved | Three versions: capacity increase and negotiated rate |
| Banyan Legal | 10 | ₹8,500 | Rejected | Partner cabins; feedback requests lower deposit and escalation |
| Kurinji Learning | 30 | ₹5,900 | Pending approval | Training layout, quarterly prepaid terms, seven-day validity |
| Delta Logistics | 60 | ₹6,100 | Approved | Two versions; 50-seat approval superseded by 60-seat expansion |
| Meadow Health Services | 16 | ₹7,600 | Pending approval | Customer-care team, private calls and access requirements |
| Orbit Digital | 120 | ₹5,800 | Pending approval | Dedicated-floor example, five-year agreement, six-month deposit |

All use an existing active proposal location, preferring `trichy-pla`. Floor descriptions and layouts are fictional sample arrangements. The script leaves the live company profile, location configurations, branding, counter, users and other proposals untouched. Existing sample IDs are skipped entirely, including samples later edited or archived by a user. Rerunning in a different year does not create a second batch. Rendering must finish successfully before the complete missing batch is inserted in one transaction.

## Run on staging

Use the deployed **web** container: it contains the Python renderer and PDF dependencies. The worker container does not. The script requires an explicit existing, active super-admin owner and matching staging origin; it defaults to a dry run. It never sends email or creates a login session.

Bundle locally from the repository root:

```sh
./node_modules/.bin/esbuild scripts/studio/seed-proposal-samples.ts --bundle --platform=node --format=cjs --external:pg --outfile=.local/seed-proposal-samples.cjs
```

Copy the bundle into `/app/seed-proposal-samples.cjs` in the staging web container using the deployment connection, then inspect the plan:

```sh
docker exec -w /app nammaoffice-web-1 node /app/seed-proposal-samples.cjs --owner=praveen@openbuildsystems.com --origin=https://staging.nammaoffice.com
```

Insert the samples:

```sh
docker exec -w /app nammaoffice-web-1 node /app/seed-proposal-samples.cjs --owner=praveen@openbuildsystems.com --origin=https://staging.nammaoffice.com --apply
```

The dates are based on the run's UTC date, offset across the preceding ten days. Pass `--date=2026-10-01` for a fixed seed date. The web container already supplies `DATABASE_URL`, `BETTER_AUTH_URL` and `CMS_PROPOSAL_PYTHON`; do not copy or print those values.

For local verification, supply the isolated local `nammaoffice_verify_` database and its matching local origin. The script rejects other local databases and non-staging public origins. Rerunning `--apply` should report ten existing records and zero to create, without rendering or updating anything.
