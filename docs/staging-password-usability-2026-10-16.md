# Staff password usability — 16 October 2026

Release `20261016-password-usability` is deployed at https://staging.nammaoffice.com, following `20261008-unlimited-amenities`. Production has not been changed.

## Changes

- Staff can choose passwords from 8 to 128 characters when accepting an invitation, resetting a password or changing it under Account security. Client forms and the authentication service use the same policy constants.
- Sign-in, set-password and change-password fields have an eye button to show or hide their value. Passwords start hidden; the controls have accessible names, keyboard support and a separate state for each field. Toggling visibility does not submit the form.
- Existing passwords continue working. Login and current-password fields do not apply the new-password minimum or truncate an existing password. No staff passwords are changed by deploying this update.

## Verification

- Production build, TypeScript, targeted ESLint and whitespace checks passed.
- Two browser tests passed against disposable local fixtures, covering desktop/mobile layout, mouse/keyboard visibility toggles, existing long-password login, eight-character invitation setup, password change, recovery and subsequent login.
- Direct API requests reject seven-character and 129-character new passwords for reset and change. Successful password changes revoke other sessions; resets revoke existing sessions.
- All 65 authentication, session and authorization regression checks passed, including rate limiting, signed cookies, disabled accounts, cross-origin rejection and protected routes.
- Desktop/mobile login and mobile Account security screenshots were visually reviewed. Test emails were captured locally; no staging staff account was reset and no external mail was sent.
- Four live browser checks passed for the desktop/mobile login and set-password forms, including eye toggles, eight-character policy, keyboard support and no horizontal overflow. These checks submitted no authentication requests.

## Deployment and preservation

Web and worker images were rebuilt and activated without a database migration. SHA-256 fingerprints of all rows in 17 protected tables match immediately before and after activation, including staff accounts, password hashes, content and proposals. Health, homepage and login checks return HTTP 200, and all 782 release source files match the workspace.

Database/media backups, runtime configuration and previous image IDs are retained at `/srv/nammaoffice-backups/20261016-before-password-usability`; the previous source release remains available for rollback. The task's disposable local database and media were removed, the previous local configuration restored and the local PostgreSQL server stopped.

Private validation and deployment evidence is retained under `.local/password-usability/`.
