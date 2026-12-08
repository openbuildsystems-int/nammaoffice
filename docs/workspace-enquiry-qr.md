# Office space enquiry QR

The standalone page is `https://nammaoffice.com/workspace-enquiry`. It is not linked from navigation, the forms directory or the sitemap and emits `noindex, nofollow`. This is an unlisted public URL: a QR scan opens the same URL as a typed or shared link, so it is not an authentication boundary.

Only the new page, its local styles/component, QR artwork and this document are added to the production baseline. Existing forms and pages are unchanged. No new dependencies, database migrations or environment variables are required.

## Response destination

The page uses Google's supported embed of the supplied form, `https://forms.gle/ApPtgFdRRs7u1m727`. The visitor remains on the NammaOffice page while Google handles validation, saving and confirmation. The page does not infer success from an iframe load or send data through an undocumented submission endpoint.

The original form has six required fields:

| Field | Type / choices |
| --- | --- |
| Name | Short answer |
| Company Name | Short answer |
| Contact Number | Short answer |
| Mail Id | Short answer |
| Location | Short answer |
| No. Of. Seats Required | `1`, `2 - 5`, `5 - 10`, `10 - 15`, `15+` |

Submissions go to the original Google Form and, if linked, its existing Google Sheet. A public responder link does not expose the sheet binding, so the destination and actual row delivery must be verified by an editor of the form/sheet. No spreadsheet ID or Google credentials belong in this public repository.

If no sheet is linked, open the form as an editor, go to **Responses → More → Select destination for responses**, and select the intended existing spreadsheet or create one. Keep the sheet private; it does not need to be published or publicly editable. See [Google's response destination instructions](https://support.google.com/docs/answer/2917686?hl=en) and [supported website embedding](https://support.google.com/docs/answer/2839588?hl=en).

For an end-to-end check, submit one clearly labelled test enquiry with non-personal test contact details, confirm Google's acknowledgement and verify the exact row in the intended sheet. A successful website build or iframe load alone does not verify sheet delivery.

## QR artwork

- `/qr/workspace-enquiry.png`: 1024 × 1024 PNG.
- `/qr/workspace-enquiry.svg`: scalable artwork for print.
- Both encode exactly `https://nammaoffice.com/workspace-enquiry`, use Q error correction and preserve a four-module white quiet zone. No expiring QR redirect service is involved.

Keep the destination URL stable after printing. The form URL can be changed in `app/workspace-enquiry/page.tsx` without replacing the printed QR. When changing the form, review its public access, mobile height, required fields and response sheet. Do not overlay a logo or crop the white margin from the supplied QR.
