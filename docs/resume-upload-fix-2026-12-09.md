# Resume PDF upload fix — 9 December 2026

Deployed to staging. Production was not changed.

The resume validator rejected valid PDFs with an initial page/zoom setting, clickable phone numbers, indirect link strings or a catalog URL dictionary. A browser-exported sample resume reproduced the user's generic upload error. `OpenAction` can describe a normal viewing destination, as documented in the [Adobe PDF reference](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/pdfreference1.5_v6.pdf#page=137).

The validator now permits local initial-page navigation, normal web/email/phone links, indirect strings and valid catalog URL bases. It retains the original PDF bytes. Scripts, automatic external opening actions, attachments, unsafe link protocols, encryption, empty PDFs, more than 30 pages and files larger than 5 MB remain rejected. Errors now distinguish unreadable files, encryption, page limits, active content and unsupported links.

Validation passed:

- Seven unit tests covering legitimate PDF features and rejected content; TypeScript, scoped ESLint and the production build.
- Browser upload recovery after a rejected file, two successful uploads, profile saves, applications, authorised poster downloads and preservation of an earlier submitted copy after replacement.
- Six live staging checks, including actual uploads/downloads of both previously failing PDF examples, anonymous download denial, blocked scripts, mobile layout and health. Browser and server runtime errors: zero.

Live checks used a reserved demo account, without saving its profile or submitting applications. The two temporary uploads and their upload events were removed after confirming neither file was referenced. Business-data fingerprints, including existing resumes and staff grants, matched before and after. Both staging web and worker are healthy; production's image and start time are unchanged.

Release: `/srv/nammaoffice-releases/20261209-resume-upload`.

Previous release: `/srv/nammaoffice-releases/20261209-opportunities-module`.

Verified backup: `/srv/nammaoffice-backups/20261209-before-resume-upload`.

Evidence and source manifests: `.local/resume-upload-2026-12-09/`. The release changes one runtime file and two regression-test files in the verified 925-file staging source. A browser-test locator was corrected after image compilation; runtime sources are identical, and tests are excluded from deployed web/worker artifacts. Both build-time and final source manifests are retained. No migration, permission change or staging seed ran.
