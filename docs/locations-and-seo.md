# Locations, testimonials and resource navigation

Local review: http://127.0.0.1:3001/ and http://127.0.0.1:3001/admin/locations.

## Updating a centre

Administrators and members can open **Locations**, choose a centre, edit its details and select **Publish changes**.

The form keeps the essentials visible: name, city, full address, phone, email, hours, a short description, photos and workspace types. Map coordinates, search descriptions and URL settings are optional and collapsed. **Save draft** and automatic saving preserve the existing public version. Preview, revision history, scheduling, archive, trash and conflict protection use the existing CMS workflow.

Changing the address clears the previous map pin and coordinates to avoid pointing visitors to the old building. The new address becomes the default map search. An editor can specify a more precise map search or coordinates under optional settings.

## Adding a centre or city

Choose **Add location**, enter the essentials and select at least one photo. Type a new city name to create its public directory page automatically. The website uses the published locations for centre pages, city pages, homepage cards, centre/city counts, footer links and sitemap entries. The first photo is the cover. Uploaded photos can be cropped without discarding their originals. Removing a photo from a draft does not delete its media file.

Previous published city/centre URLs redirect to the new URL after an editor changes them. Historical URLs remain reserved. Centres may share a slug in different cities. Archiving a centre removes its public page and directory entries; a city disappears when it has no published centres.

The existing booking service still uses Zoho's room catalogue and exact option values in `lib/data/zoho-venues.ts`. New centres receive WhatsApp enquiries immediately. Online room booking requires the matching rooms to be configured in Zoho and its existing mapping. This change does not send any requests to Zoho or alter its forms.

## Setup and migration

Run `npm run cms:setup` as part of the existing VPS setup before starting the updated web process and worker. Migration `004-locations.sql` adds the location content type and public publication timestamps. Setup imports the ten existing repository centres in a single transaction, preserving their addresses and existing photography. A durable import marker makes repeated setup safe: it does not overwrite edits or resurrect archived centres. Backups already include these records, revisions and uploaded media through the existing database and media backup process.

Use `npm run cms:dev` for local startup. It applies setup automatically. No cloud storage operations are needed for this feature. CMS location photos use the worker's prepared WebP directly, avoiding an additional Next.js image transformation.

## Testimonials and resources

Testimonials use a responsive, scrollable quote layout with client names, initials, role/company and centre. Visitors can swipe, use keyboard scrolling or use labelled previous/next buttons. Three cards fit on desktop, two on tablets and one with a preview of the next on phones. Long quotes open in a full-text dialog with Escape-to-close and focus restoration. Navigation wraps at either end. There is no autoplay, and navigation respects reduced motion. Actual published quotes are rendered in HTML. Empty testimonials hide the section; a single testimonial needs no navigation controls. The local demo quotes remain clearly labelled as fictional.

Resources contains **Blogs**, **Client Stories**, and **News & Videos** only when their respective sections have published content. If none do, the entire Resources menu is hidden on desktop and mobile. Drafts, unpublished scheduled entries and trashed entries do not count; a live entry still counts while its next revision is being edited. Visibility is checked from public revisions when the page is loaded, without browser polling or Blob requests. There is no `/resources` overview route or sitemap entry.

## Search metadata

- CMS articles have canonical URLs, descriptions, social preview images with fallbacks, author names and publication dates.
- Article, BlogPosting or NewsArticle JSON-LD and breadcrumbs describe the actual published content. CMS strings are escaped before inclusion in JSON-LD.
- The first publication timestamp remains stable on republishing. The modification timestamp changes on publication, including worker-scheduled publishing, and not on private draft saves.
- Paginated article indexes use their own canonical URLs. Out-of-range pages return 404.
- The sitemap includes published content and public article modification dates. Static page dates are omitted instead of claiming they changed on every request.
- Centre pages use LocalBusiness structured data with the published address and photos. Unknown coordinates, unsupported free-text opening-hour formats and unverified ratings are omitted. Free-text opening hours remain visible on the page.
- The homepage has Organization and WebSite data. Admin pages retain noindex and are excluded from the sitemap.

References: [Google article structured data](https://developers.google.com/search/docs/appearance/structured-data/article), [pagination guidance](https://developers.google.com/search/docs/specialty/ecommerce/pagination-and-incremental-page-loading), [sitemap guidance](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap), [LocalBusiness schema](https://schema.org/LocalBusiness). Search engines decide indexing and rich-result display; this implementation supplies accurate crawlable information.

## Verification

`npm test` covers validation, new-city derivation, permissions and SEO metadata. `npm run cms:verify` builds production output and runs the existing CMS checks, additional location/SEO HTTP checks, and desktop/mobile browser scenarios against a separate local PostgreSQL database. It does not create test centres in the review database or contact real Google sign-in, email, or Zoho services.

## Admin navigation, fixed amenities and the media library

The admin header and navigation stay visible while the content area scrolls. On short desktop screens the menu has its own scrollbar; on phones it remains a horizontal menu above the scrolling content.

Amenities use the original fixed website lists. There are no amenity checkboxes, custom additions, wording overrides or reusable suggestions in the CMS. Existing centres retain their standard selections and new centres start with the standard catalogue automatically. The homepage restores the original twelve-icon section. Legacy custom amenity data remains readable in saved revisions for compatibility, but is omitted from public pages and structured data.

The **Media library** is optional for routine editing: every content editor already lets staff upload or choose an image. Keep the library for finding reusable uploads, viewing originals, adjusting crops, retrying failed processing and managing unused media. Ready thumbnails now open a preview instead of appearing disabled. The library fetches once on entry or search and refreshes after uploads/actions. Automatic refresh runs only while visible items are being processed and the browser tab is visible. Failed or slow requests show an error and **Try again**, and obsolete search requests are cancelled. Failed demo processing examples remain intentionally labelled as demos.
