# Opportunities, SheRise and iShoot

The public **Explore** menu contains Opportunities, SheRise — Workspaces for Women, and iShoot — Podcast Studio. It is available in the desktop navigation and the mobile menu. The pages also have footer links and canonical/social metadata.

## Public pages

- `/opportunities`: job directory. Job seekers sign in to apply with their saved profile and resume; employers manage their postings and applications in their hiring workspace. See [job-portal.md](job-portal.md).
- `/opportunities/talent`: curated candidate directory, with 12 profiles per page. Search names, professional titles, summaries and skills; filter by city, field of work and work arrangement. Filters are retained in pagination links, and applying a new search starts at page one.
- `/opportunities/[slug]`: candidate name, professional title, summary, city, experience, skills, work preferences, availability, education, languages, optional public contact/portfolio links, and a PDF resume download. There is no interest button, application form, visitor account or interest-notification workflow.
- `/sherise`: workspace introduction, intended audiences, use cases, visit/enquiry steps and FAQs.
- `/ishoot`: podcast and live commerce introduction, recording use cases, enquiry steps and FAQs.

The initiative enquiries open WhatsApp with the relevant subject, using the existing NammaOffice contact number. Prices, specific locations, equipment packages and other unconfirmed service details are left for the team to confirm.

## Managing candidates

Open `/admin/opportunities/talent`. Super admins have access automatically; admins and staff need the **Opportunities** grant from a super admin in **Settings → Team & access**. The migration does not add grants to existing accounts. These curated public profiles are separate from private job-seeker accounts and application resumes.

1. Select **Add candidate** and enter the candidate's approved professional details. Add skills with Enter or paste a comma-separated list.
2. Upload a PDF resume, up to 5 MB and 30 pages. The server validates the file contents and rejects unreadable, encrypted, executable or attachment-bearing PDFs.
3. Save and preview the draft. Publication requires a name, profile URL, summary, field of work, professional title, city, experience, at least one skill and a resume.
4. Select **Publish now**. Later changes are private until **Publish changes**. Replacing a resume does not replace the public download until the new version is published.
5. Use **Unpublish & archive** to remove both the public profile and its resume download. Trash, restore, revision history, scheduled publishing, autosave and stale-edit protection use the existing CMS workflow.

Contact information is optional and public when supplied. The editor explains that the profile and resume are public after publication. Resume uploads require the Opportunities grant independently of shared image-library access.

## Storage and release

Apply `db/023-opportunities.sql` through the existing `migrateStudio()` migration runner before starting the new application version. It adds the content kind, expands the permitted module list without changing existing grants, and creates `studio_opportunity_resumes`.

Resume bytes are immutable PostgreSQL records associated with a single candidate entry, included in normal database backups. Staff download routes require module access. Public downloads resolve only the current published revision and use `private, no-store`, attachment, nosniff and noindex headers. Archive/trash immediately removes public access, including through old profile URLs. Replacing a resume preserves older files for revision history.

Deployed to staging on 4 December 2026 as part of the [complete site release](staging-full-site-2026-12-04.md), initially without demonstration profiles. On 8 December 2026 the client requested 24 fictional profiles and sample resumes for Browse talent; see [the staging sample-data release](staging-talent-demo-2026-12-08.md). Production was not changed.

## Local demonstration

`scripts/studio/seed-opportunities-demo.ts --verification` creates 24 explicitly fictional profiles and sample PDFs in an isolated local verification database. The script refuses remote or ordinary application databases. It is not called by setup, migration, build or application startup. A normal empty database shows an honest empty state until staff publish real profiles.

Demonstration profiles and PDFs are labelled, candidate pages are noindex, and sample profiles are excluded from the sitemap. The local preview runs at `http://127.0.0.1:3012`. Private access details, launch scripts and verification evidence are in `.local/opportunities-2026-12-03/`; those files are ignored by Git. The preview uses its own database, authentication secret and local mail configuration.

## Images

The original SheRise and iShoot logos and existing AI interiors were taken from `output/design/namma-office-stall-initiatives-v2/Assets/`. Two new supporting images were created with the built-in image-generation tool. All final assets are in `public/images/explore/`; generation prompts and provenance are in [explore-image-prompts.json](explore-image-prompts.json). Pages label the AI concept imagery. The photographs are optimised WebP files; the original iShoot SVG is preserved.

## Verification

- `npm test`: 189 passed, four existing environment-dependent tests skipped.
- `scripts/studio/test-opportunities.ts`: 122 checks covering access, PDF validation and privacy, cross-profile file substitution, draft/public separation, stale edits, revision restoration, scheduling, archive/trash, search and pagination.
- `scripts/studio/test-granular-access.ts`: 1,217 access checks, including the new module and concurrent permission revocation.
- All 18 browser scenarios passed. Coverage: public search, filters, pagination, downloads, staff create/preview/publish/edit/unpublish, the existing admin navigation suite, and public pages/menu/images at 320, 390, 768, 1024 and 1440 pixels. Screenshots are in `.local/opportunities-2026-12-03/screenshots/`.
- TypeScript, affected-file ESLint and the production Webpack build passed.

This workspace's default Turbopack build encounters an existing Python symlink under `tmp/stall-branding-venv/bin/python3`, traced through the proposal renderer. Verification used the documented `next build --webpack` option. No existing temporary environment or artifact was moved or removed.
