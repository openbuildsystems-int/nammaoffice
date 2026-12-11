import test from "node:test";
import assert from "node:assert/strict";
import { attachmentSelectionError, dateRangeError, isValidDate, isValidEmail, isValidPhone } from "../lib/forms/validators";
import { publicFormError, submissionConfirmed } from "../lib/forms/submission";
import { formatBookingDateTime, parseBookingDateTime } from "../lib/forms/booking-date";

test("booking time stays at the requested Indian centre time on a UTC server", () => {
  const previous = process.env.TZ;
  process.env.TZ = "UTC";
  try {
    const local = parseBookingDateTime("2026-10-01T10:00")!;
    assert.equal(local.toISOString(), "2026-10-01T04:30:00.000Z");
    assert.equal(formatBookingDateTime(local), "01-Oct-2026 10:00 AM");
    assert.equal(formatBookingDateTime(parseBookingDateTime("2026-10-01T10:00:00+05:30")!), "01-Oct-2026 10:00 AM");
    assert.equal(formatBookingDateTime(parseBookingDateTime("2026-10-01T04:30:00Z")!), "01-Oct-2026 10:00 AM");
    assert.equal(parseBookingDateTime("2026-10-01T10:00:00-04:00")!.toISOString(), "2026-10-01T14:00:00.000Z");
    for (const value of ["2026-02-31T10:00", "2026-02-29T10:00", "2026-10-01T24:00", "2026-10-01T10:60", "2026-10-01T10:00:60", "2026-10-01T10:00+05:99", "2026-10-01T10:00junk", "2026-10-01", " 2026-10-01T10:00 "]) assert.equal(parseBookingDateTime(value), null, value);
  } finally { if (previous === undefined) delete process.env.TZ; else process.env.TZ = previous; }
});

test("public phone/email validation matches API limits while accepting normal formatting", () => {
  for (const value of ["9876543210", " +91 (98765) 43210 ", "+1234567890123"]) assert.equal(isValidPhone(value), true, value);
  for (const value of ["abc9876543210", "98+76543210", "9e876543210", "987654321", "+12345678901234"]) assert.equal(isValidPhone(value), false, value);
  assert.equal(isValidPhone("+1234567890123", 12), false, "Bookings have a stricter provider limit");
  assert.equal(isValidEmail(" person@example.invalid "), true);
  assert.equal(isValidEmail(`${"a".repeat(250)}@x.in`), false);
});

test("dates reject calendar rollover and reversed ranges without rejecting past dates", () => {
  for (const value of ["2024-02-29", "2026-12-31", "1990-01-01"]) assert.equal(isValidDate(value), true, value);
  for (const value of ["2026-02-29", "2026-02-31", "2026-13-01", "2026-00-00", "2026-01-01T00:00:00Z", "invalid"]) assert.equal(isValidDate(value), false, value);
  assert.equal(dateRangeError("2026-10-10", "2026-10-09"), "End date must be on or after the start date.");
  assert.equal(dateRangeError("2026-10-10", "2026-10-10"), null);
  assert.equal(dateRangeError("1990-01-01", "1991-01-01"), null);
});

test("attachments enforce the advertised types and size before any submission", () => {
  const file = { name: "photo.JPEG", type: "image/jpeg", size: 1024 };
  assert.equal(attachmentSelectionError(file, ".jpg,.jpeg,.png,.pdf", 5), null);
  assert.match(attachmentSelectionError({ ...file, size: 0 }, ".jpeg", 5)!, /empty/);
  assert.match(attachmentSelectionError({ ...file, size: 5 * 1024 * 1024 + 1 }, ".jpeg", 5)!, /5 MB/);
  assert.match(attachmentSelectionError({ ...file, name: "payload.html", type: "text/html" }, ".jpg,.pdf", 5)!, /file types/);
  assert.match(attachmentSelectionError({ ...file, type: "text/html" }, ".jpeg", 5)!, /PDF, PNG, JPEG or WebP/);
});

test("errors are readable and malformed/provider internals never become rendered content", () => {
  assert.equal(publicFormError(400, { error: "Missing field: bookingPersonName" }), "Please enter the booking person's name.");
  assert.equal(publicFormError(400, { error: "Missing field: secretInternalKey" }), "Please complete the required fields and try again.");
  assert.match(publicFormError(429, {}), /15 minutes/);
  assert.match(publicFormError(413, {}), /5 MB/);
  for (const error of [{ pattern: "[a-z]+" }, ["raw"], "Invalid string: must match pattern /^[a-z]+$/", "<script>bad</script>", "{\"issues\": []}"]) assert.match(publicFormError(400, { error }), /Your details are still here/);
  assert.match(publicFormError(500, { error: "Server misconfigured" }), /could not confirm/);
  assert.equal(publicFormError(400, { error: "End date must be on or after the start date." }), "End date must be on or after the start date.");
});

test("HTTP 200 alone cannot produce a false received confirmation", () => {
  for (const body of [null, {}, [], "OK", { success: "true" }, { success: false }, { error: "upstream failure" }]) assert.equal(submissionConfirmed({ ok: true }, body), false);
  assert.equal(submissionConfirmed({ ok: false }, { success: true }), false);
  assert.equal(submissionConfirmed({ ok: true }, { success: true }), true);
});
