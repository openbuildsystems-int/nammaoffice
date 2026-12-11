# Three-level administration and proposal generator

The admin workspace uses **Super admin → Admin → Staff**. Staff retains the internal role key `member` so existing identities remain compatible. The generator is at `/admin/proposals`.

| Capability | Super admin | Admin | Staff |
| --- | --- | --- | --- |
| Invite users; manage roles, grants and accounts | Yes | No | No |
| Open a business or content module | All modules | Explicit grant required | Explicit grant required |
| Configure settings within a granted module | Yes | Yes | No |
| Global activity log and local authentication mail | Yes | No | No |
| Account security and own password | Yes | Yes | Yes |

Only super admins have implicit module access. Admins and staff receive only the modules explicitly selected in **Settings → Team & access → Edit access**. Proposal generator, Reimbursements and AI Review are separate choices, alongside the existing content modules. Select the modules on invitation or edit them later. Assigning every module does not grant team-management rights; only the Super admin role does that.

Reimbursements and AI Review are no longer available to everyone by default. Existing explicit grants are retained. Granting a module does not make a person a proposal head, reimbursement approver or finance user: assign those responsibilities separately in that module's settings. Only active accounts with the relevant module access are eligible. Reimbursements retain independent approvals and prohibit self-approval or payment of one's own claim. Proposal admins with access can explicitly approve their own work; other proposals require a head assignment.

Pages, APIs, private documents and queued work enforce current database permissions. Role changes, grants, disabling and session revocation invalidate existing sessions. Permission-sensitive mutations recheck the account under a database lock, including requests already waiting when access is revoked. Queued AI reviews from revoked users are cancelled before a provider request; reimbursement notifications omit recipients who lost access. Role changes clear previous module grants, so assign the intended modules afterward. The final active super admin cannot be demoted or disabled.

Migration `024-explicit-module-access.sql` enables these grants and signs non-super-admin accounts out once. It does not change roles, passwords, existing explicit grants or business records. The owner can then grant access to any required admin or staff account.

## Upgrade

Migration `009-three-level-access.sql` promotes the earliest active existing administrator to Super admin. Other administrators remain Admin. Existing staff retain their Website content grant; Proposal generator access is opt-in. Existing sessions are cleared once, so everyone must sign in again after deployment. The password and email of existing accounts are unchanged. Fresh installations create a Super admin through `cms:setup`.

Migrations `010` and `011` add proposals and the original NammaOffice company profile, brand logo, amenities catalogue and Trichy PLA location/map from `ai-coworker`. The source defaults are editable in Locations & settings. They are applied once and subsequent deployments preserve edits. Proposal locations are commercial presets, separate from the public website's centre directory. Existing proposals from `ai-coworker` are not imported; new references start with this installation's counter.

## Proposal workflow

1. A super admin grants **Proposal generator** to the required account.
2. Staff choose a searchable location and enter the client, seat count, monthly price, terms, amenities and priced premium addons. Location defaults prefill the offer; proposal overrides apply only to that offer.
3. Generation snapshots those facts and produces a PDF with GST-inclusive prices, discounts, itemised addons and terms. The page count depends on the content; the separate seat-allocation section is omitted. Only the DRAFT-watermarked version is available before approval.
4. An eligible reviewer approves that exact version or rejects it with a required note. Admins and super admins may explicitly approve proposals they created or regenerated without a module-head assignment. Employees need another reviewer, even when they are assigned heads. Generating a draft never approves it automatically.
5. The current approved PDF can be viewed/downloaded by its creator and administrators. Downloads are audited. Regeneration keeps the reference, creates a new version and invalidates the previous approval. Archiving prevents changes while retaining an existing approved download.

Staff see their own proposals; assigned heads can also read and review other proposals. Regeneration and archive remain restricted to owners and administrators. Clean PDFs are denied for pending, rejected or superseded versions. Decisions and regeneration include the version the caller reviewed, so a stale tab cannot approve a replacement. Row locks serialize decisions. Reference counters and documents commit together; failed renders roll back the reference allocation. Concurrent render requests are bounded across application processes and return a retry message when busy. Settings and location text use revision checks to prevent stale edits from overwriting newer ones.

The generator UI, Pydantic schemas, calculations and print template are copied from `/Users/praveen/Documents/POC/ai-coworker`. The Next.js service replaces the source app's organisation/agent authentication and persistence. It uses the website's Better Auth identity and PostgreSQL database. There is no connection to the running `ai-coworker` service and no AI model call. Submission and decision notifications use the transactional email queue; decisions and comments also appear in the workspace. See [Proposal approvals and discussion](./proposal-approval-workflow.md) for reviewer configuration and the current self-approval policy.

## Renderer and operations

The private Python renderer is a child process using JSON on stdin/stdout. It has no HTTP listener or database credentials. The executable/script is fixed by server configuration, inputs never enter a shell, render duration/output are bounded, and external/file resource fetching is blocked. Logo/map uploads are decoded and normalized using Sharp before storage.

Docker installs Python, WeasyPrint, Pango/Harfbuzz and Carlito/DejaVu fonts in the web image. `CMS_PROPOSAL_PYTHON` is set to `/opt/proposals/bin/python`. PDFs, settings, maps, versions and audit events live in PostgreSQL and are included in the existing database backup. They have no public file URL and are served with `private, no-store` caching.

For local development:

```sh
npm run proposals:setup
npm run cms:dev
```

The local launcher selects `.local/proposal-venv/bin/python`. Direct `next dev` users can set `CMS_PROPOSAL_PYTHON` to its absolute path in their private environment. On macOS install the WeasyPrint system libraries if they are absent; the Docker image includes them.

Verification:

```sh
npm test
npm run lint
npm run cms:verify
.local/proposal-venv/bin/pip install pytest pypdf
.local/proposal-venv/bin/python -m pytest services/proposal-renderer/test_proposals.py -q
```

`cms:verify` creates an isolated loopback database, builds the application, runs CMS/mail/identity/location/form/access checks, proposal/RBAC HTTP checks and browser scenarios. Production databases are refused by test scripts. Source renderer tests cover escaping, arithmetic, layout density, five-page bounds and flowing annexures. The HTTP suite additionally covers stale versions, concurrent decisions, owner isolation, privilege escalation, revoked PDF access and settings conflicts.

Deployment needs the Docker/VPS runtime; the older Vercel workflows do not provision this Python renderer or the persistent CMS services. Deploy with the staging runtime environment in `/etc/nammaoffice/cms.env`, preserving database/media volumes. Never use `docker compose down -v`.
