# Homepage posters and logo cropping

## Publish a homepage poster

1. Open **Homepage posters** and add a poster.
2. Upload the artwork, or choose an existing image. The editor uses the file name for its initial description; you can improve that description for screen-reader users.
3. Optionally add a complete website link to make the poster clickable.
4. Review the artwork preview and select **Publish poster**. Use **Update poster** for later changes.

The whole image fits automatically without stretching. The same artwork appears on desktop and mobile. A poster does not need a title form, display dates, an expiry date, a priority, or separate mobile artwork.

The most recently published poster appears beside the homepage headline. It stays available until you remove it, and publishing another poster replaces it on the homepage. Republishing an older poster makes it current again. Use **Remove from homepage** to archive it; the previous eligible poster can then appear. If none remain, the normal homepage hero appears.

A configured poster shares the original workspace carousel and background photographs. The complete artwork fits within the first visible screen below the fixed header, alongside the headline on desktop and beneath a compact headline on mobile. Booking links and carousel controls remain visible. Both available width and height limit the artwork, so tall posters become narrower on short screens instead of extending beyond the viewport. Automatic fit preserves the complete image at its original proportions. Image dimensions are included in the initial page response to reserve space while the artwork loads.

Replacing artwork or saving a draft leaves the public version unchanged until you publish. Existing browser tabs show changes after a reload. Prior revisions remain stored for recovery.

Staff need **Homepage posters** access to edit and publish posters. **Media library** access is also required to upload or manage artwork; staff without it can choose existing ready images.

## Existing promotions

Previously published promotions retain their artwork, mobile variants, text panels, links, display dates and priority. They continue to follow their original date and priority rules unless you intentionally update them through the new poster flow. New simple posters take precedence; older eligible campaigns remain a fallback when no simple poster is published.

Publishing through the simplified editor uses one image with automatic fit, removes old timing and priority settings, and keeps the optional poster link. Previous revisions are retained. Older promotions with expiry dates still disappear automatically from an open page when their time ends.

Removing a poster from the homepage does not revoke previously downloaded or cached images.

## Crop a client logo

1. Open **Client logos**, choose a client and select its artwork. Use **Adjust crop** to edit an existing image from its preserved original.
2. Choose **Crop the original**. Drag a corner to resize the selection or drag inside to move it. Shape presets and precise coordinates are available. Arrow keys move the focused selection or corner; Shift increases the step.
3. Adjust padding and, if needed, trim unused borders. Review the light and dark previews.
4. Select **Prepare image**, inspect the processed output, and choose **Use this image**.
5. Publish the logo changes when ready.

Cropping requires **Media library** access and creates new prepared artwork. Original files and prior published versions remain available. Cropping changes the draft until publication; images preserve their proportions.

## Verification

Run `npm test` for validation, image-processing and permission checks. `npm run cms:verify` uses an isolated local database for the publishing, access and browser workflows. The focused `node --import tsx scripts/studio/test-promotion-selection.ts` command checks actual homepage selection SQL using temporary tables, including legacy priorities, blank expiry, newest publication, draft isolation and removal fallback.
