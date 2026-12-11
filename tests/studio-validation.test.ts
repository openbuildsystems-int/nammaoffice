import test from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import { entryDataSchema, validateRichText, validatePublication, ContentValidationError } from "../lib/studio/validation";
import { locationDetailsSchema, slugify } from "../lib/studio/location-data";
import { validationFailure } from "../lib/studio/validation-errors";
import { failure, multipartBody, StudioError } from "../lib/studio/access";

function invalid(schema: z.ZodType, input: unknown) {
  const result = schema.safeParse(input);
  assert.equal(result.success, false);
  if (result.success) throw new Error("Expected invalid fixture");
  return result.error;
}

test("validation responses identify nested fields without raw regex or rejected values", async () => {
  const error = invalid(entryDataSchema, { location: { citySlug: "../SECRET", email: "PRIVATE-invalid-email" }, date: "yesterday" });
  const result = failure(error);
  assert.equal(result.status, 422);
  assert.equal(result.headers.get("cache-control"), "private, no-store");
  const body = await result.json();
  assert.match(body.error, /Location · City URL: Use letters, numbers and hyphens/);
  assert.match(body.fieldErrors["location.email"][0], /Email: Enter a valid email address/);
  assert.match(body.fieldErrors.date[0], /YYYY-MM-DD/);
  assert.doesNotMatch(JSON.stringify(body), /SECRET|PRIVATE|Invalid string|must match pattern|\^\[/);
});

test("raw Zod format messages and limits are translated into contextual guidance", () => {
  const schema = z.object({
    code: z.string().regex(/^hidden-secret-pattern$/),
    additional_emails: z.array(z.string().email()),
    title: z.string().max(5),
    priority: z.number().int().max(1000),
    gallery: z.array(z.string()).max(1),
    scheduledAt: z.string().datetime(),
  });
  const result = validationFailure(invalid(schema, { code: "bad", additional_emails: ["bad"], title: "too long", priority: 1001, gallery: ["a", "b"], scheduledAt: "today" }).issues);
  assert.equal(result.fieldErrors.code[0], "Code: Check the format of this field and try again.");
  assert.match(result.fieldErrors["additional_emails.0"][0], /Notification emails · item 1: Enter a valid email address/);
  assert.equal(result.fieldErrors.priority[0], "Priority: Enter a value no more than 1000.");
  assert.equal(result.fieldErrors.gallery[0], "Gallery images: Choose no more than 1 item.");
  assert.match(result.fieldErrors.scheduledAt[0], /valid date and time/);
  assert.doesNotMatch(JSON.stringify(result), /hidden-secret-pattern|Too big|ISO datetime/);
});

test("optional union fields preserve the useful branch and full nested path", () => {
  const schema = z.object({ location: z.object({ email: z.string().email().or(z.literal("")) }) });
  for (const email of [null, 22, {}, []]) {
    const result = validationFailure(invalid(schema, { location: { email } }).issues);
    assert.deepEqual(Object.keys(result.fieldErrors), ["location.email"]);
    assert.equal(result.error, "Location · Email: Enter text for this field.");
  }
});

test("custom domain messages survive formatting and unknown keys are not echoed", () => {
  const schema = z.object({ key: z.string().regex(/^valid$/, "Choose a location code with letters and hyphens."), name: z.string().min(2, "Use at least two letters in the name.") }).strict();
  const result = validationFailure(invalid(schema, { key: "bad", name: "x", "<private-field>": true }).issues);
  assert.match(result.fieldErrors.key[0], /Choose a location code with letters and hyphens\./);
  assert.match(result.fieldErrors.name[0], /Use at least two letters in the name\./);
  assert.match(result.fieldErrors._form[0], /unsupported fields/);
  assert.doesNotMatch(JSON.stringify(result), /private-field|expected|Unrecognized/);
});

test("required fields, whole numbers and invalid selections are actionable", () => {
  const result = validationFailure(invalid(z.object({ name: z.string(), order: z.number().int(), role: z.enum(["admin", "member"]) }), { order: 1.5, role: "root" }).issues);
  assert.equal(result.fieldErrors.name[0], "Name: This field is required.");
  assert.equal(result.fieldErrors.order[0], "Display order: Enter a whole number.");
  assert.equal(result.fieldErrors.role[0], "Role: Choose one of the available options.");
});

test("URL slugs normalize ordinary typing without accepting paths or unsafe punctuation", () => {
  const value = entryDataSchema.parse({ slug: "  New_Office — Centre  ", location: { citySlug: "  COIMBATORE City  " } });
  assert.equal(value.slug, "new-office-centre");
  assert.equal(value.location.citySlug, "coimbatore-city");
  assert.equal(entryDataSchema.parse({ slug: "   " }).slug, "");
  for (const slug of ["../admin", "https://evil.test", "a/b", "a\\b", "a?b", "%2e%2e", "<script>", "a".repeat(161)]) assert.equal(entryDataSchema.safeParse({ slug }).success, false);
  assert.equal(locationDetailsSchema.safeParse({ citySlug: "x".repeat(151) }).success, false);
  assert.equal(slugify(`${"a".repeat(149)} b`), "a".repeat(149));
});

test("repository image paths retain traversal and external URL protections with useful messages", () => {
  for (const image of ["/images/../private", "https://evil.test/a.jpg", "/images/%2e%2e/private", "/images/a?x=1"]) {
    const result = validationFailure(invalid(entryDataSchema, { location: { existingImages: [image] } }).issues);
    assert.match(result.error, /Centre images · item 1: Choose an existing centre image/);
    assert.doesNotMatch(result.error, /regex|pattern/);
  }
});

test("malformed article content always becomes a field validation error", async () => {
  const malformed: unknown[] = [null, [], "text", { type: "paragraph" }, { type: "doc", content: false }, { type: "doc", content: null },
    { type: "doc", content: [null] }, { type: "doc", content: [{ type: "iframe" }] },
    ...[{}, null, false, [null], [{ type: "link", attrs: [] }], [{ type: "link", attrs: { href: "https://user:password@example.com" } }], [{ type: "link", attrs: { href: {} } }]]
      .map(marks => ({ type: "doc", content: [{ type: "text", text: "test", marks }] })),
  ];
  for (const body of malformed) {
    const error = invalid(entryDataSchema, { body });
    const result = failure(error);
    assert.equal(result.status, 422);
    const data = await result.json();
    assert.deepEqual(Object.keys(data.fieldErrors), ["body"]);
    assert.match(data.error, /Content: /);
    assert.doesNotMatch(data.error, /TypeError|\.map|Invalid input|password@example/);
  }
});

test("article complexity limits remain enforced, including JSON with excessive depth", () => {
  let nested: unknown = { type: "paragraph" };
  for (let i = 0; i < 25; i++) nested = { type: "doc", content: [nested] };
  assert.match(validationFailure(invalid(entryDataSchema, { body: nested }).issues).error, /too many nested blocks/);
  let deep: unknown = {};
  for (let i = 0; i < 20000; i++) deep = { extra: deep };
  assert.match(validationFailure(invalid(entryDataSchema, { body: { type: "doc", extra: deep } }).issues).error, /too many nested blocks/);
  assert.match(validationFailure(invalid(entryDataSchema, { body: { type: "doc", content: [{ type: "text", text: "a".repeat(150001) }] } }).issues).error, /under 150 KB/);
});

test("article formatting preserves supported content without unsafe attribute coercion", () => {
  const doc = validateRichText({ type: "doc", content: [{ type: "heading", attrs: { level: { toString: null, valueOf: null } }, content: [{ type: "text", text: "Hello", marks: [{ type: "bold" }, { type: "link", attrs: { href: " https://example.com " } }] }] }] });
  assert.deepEqual(doc.content?.[0].attrs, { level: 2 });
  assert.equal(doc.content?.[0].content?.[0].marks?.[1].attrs?.href, "https://example.com");
  assert.throws(() => validateRichText(undefined), ContentValidationError);
});

test("strict content schemas and publication boundaries remain intact", () => {
  assert.equal(entryDataSchema.safeParse({ owner_id: "admin" }).success, false);
  assert.equal(entryDataSchema.safeParse({ website: "javascript:alert(1)" }).success, false);
  assert.throws(() => validatePublication("blog", entryDataSchema.parse({})), ContentValidationError);
  const expected = new Error("Unexpected transform bug");
  assert.throws(() => entryDataSchema.parse({ body: { toJSON() { throw expected; } } }), error => error === expected);
});

test("application and conflict statuses stay intact; genuine errors stay private server errors", async context => {
  const validation = await failure(new StudioError("Fix the amount.", 422, { amount: ["Enter a positive amount."] })).json();
  assert.deepEqual(validation, { error: "Fix the amount.", fieldErrors: { amount: ["Enter a positive amount."] } });
  assert.equal(failure(new StudioError("Not allowed.", 403)).status, 403);
  assert.equal(failure({ code: "23505" }).status, 409);
  const log = context.mock.method(console, "error", () => {});
  for (const error of [null, undefined, new Error("private SQL detail"), { name: "ZodError", issues: [] }]) {
    const result = failure(error);
    assert.equal(result.status, 500);
    assert.doesNotMatch(JSON.stringify(await result.json()), /private SQL detail|ZodError/);
  }
  assert.equal(log.mock.callCount(), 4);
});

test("malformed multipart uploads return actionable 400 without relaxing byte limits", async () => {
  for (const contentType of ["", "application/json", "multipart/form-data", "multipart/form-data; boundary=missing"]) {
    await assert.rejects(multipartBody(new Request("http://localhost/upload", { method: "POST", headers: { "content-type": contentType }, body: "not multipart" }), 1000), error => error instanceof StudioError && error.status === 400 && /Choose the image again/.test(error.message));
  }
  await assert.rejects(multipartBody(new Request("http://localhost/upload", { method: "POST", body: "a".repeat(50) }), 20), error => error instanceof StudioError && error.status === 413);
  const form = new FormData();
  form.set("purpose", "image");
  form.set("file", new Blob(["image fixture"], { type: "image/png" }), "fixture.png");
  const parsed = await multipartBody(new Request("http://localhost/upload", { method: "POST", body: form }), 1000);
  assert.equal(parsed.get("purpose"), "image");
  assert.equal((parsed.get("file") as File).name, "fixture.png");
});
