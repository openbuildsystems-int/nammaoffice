# Homepage images and poster visibility

The existing staging poster had been saved only as a draft: entry `64bd6192-5d8b-4e9e-badd-db543ce897fe` had no published revision, and its ready artwork was correctly private. Published that existing poster using the normal admin editor, preserving its image and copy. The publication succeeded as version 6, and an anonymous browser loaded and decoded its image from the public homepage. Poster draft labels now explicitly say that publishing is required to display the image.

A separate carousel issue caused apparent missing homepage images. Background slides used lazy loading, but the carousel switched their opacity before the next image had loaded. A delayed-response reproduction showed the decoded first image at opacity 0 while the undecoded second image was at opacity 1. On a simulated slow connection, later backgrounds did not start loading until about eight seconds after page navigation.

The carousel now requests background images eagerly, prioritizes the first image, and keeps the current scene visible until the selected image is decoded. Failed images retain the current scene and can be retried. No homepage artwork files were missing in the anonymous image checks.

Target release: `/srv/nammaoffice-releases/20261002-homepage-images`

Previous release: `/srv/nammaoffice-releases/20261002-simple-posters`

Backups: `/srv/nammaoffice-backups/20261002-before-homepage-images`

Validation and deployment completed:

- Production build, TypeScript and focused ESLint passed.
- 57 unit tests passed; four unrelated legacy Redis tests remain skipped.
- All 11 focused local browser scenarios passed: image decoding on fresh visits/reloads, anonymous poster publishing and six promotion regressions, delayed backgrounds, corrupt images with retry, and rapid navigation.
- The deployed staging homepage decoded all 95 rendered image elements in each of four anonymous checks: desktop 1440 and phone 390, both fresh navigation and reload. No failed image requests or broken images remained; the expected poster was present in every check.
- The delayed-image and corrupt-image carousel scenarios passed in the initial staging run. The rapid-navigation scenario passed in a targeted recheck after the test was made to wait for hydrated controls; the original trace showed its clicks arrived before handlers were attached. No production change was needed for that test timing correction. All live carousel checks used browser-local response interception only.
- The real poster remained published at version 6 with its original image throughout the code deployment. The admin editor now clearly indicates its published status.

Temporary verification accounts were disabled and their sessions revoked after validation. Local and remote temporary credential files were removed. No production-domain deployment was performed; this release updates staging.
