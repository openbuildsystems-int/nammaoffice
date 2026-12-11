import { promises as fs } from "node:fs";
import assert from "node:assert/strict";
const config = JSON.parse(await fs.readFile(".local/verification.json", "utf8"));
const url = new URL(config.databaseURL);
if (!["localhost", "127.0.0.1"].includes(url.hostname) || !url.pathname.startsWith("/nammaoffice_verify_")) throw new Error("Requires isolated local fixtures.");
process.env.DATABASE_URL = config.databaseURL; process.env.CMS_DATA_DIR = config.dataDir; process.env.BETTER_AUTH_URL = config.baseURL;
process.env.CMS_MAIL_MODE = "resend"; process.env.PUBLIC_FORMS_MODE = "live"; process.env.RESEND_API_KEY = "re_test_fixture";
const { query, pool } = await import("../../lib/studio/db");
const { POST: retiredFranchise } = await import("../../app/api/franchise/route");
const { readPublicForm, validateAttachment } = await import("../../lib/forms/server");
const { uploadZohoFile, submitToZohoFormJson } = await import("../../lib/zoho");
let checks = 0, calls = 0;
const eq = (a: unknown, b: unknown, why: string) => { assert.equal(a, b, why); checks++; };
const originalFetch = globalThis.fetch;
globalThis.fetch = async () => { calls++; throw new Error("Retired enquiries must never contact a provider."); };
try {
  await query("DELETE FROM studio_limits WHERE key LIKE 'public-form:%'");
  const before = (await query("SELECT count(*)::int AS count FROM studio_enquiries"))[0].count;
  for (const mode of ["resend", "local"]) {
    process.env.CMS_MAIL_MODE = mode;
    const result = await retiredFranchise();
    eq(result.status, 410, `${mode}: retired franchise form is unavailable`);
    eq((await result.json()).success, undefined, "Retired endpoint cannot report a successful submission");
  }
  eq(calls, 0, "Retired enquiries cannot send notifications");
  eq((await query("SELECT count(*)::int AS count FROM studio_enquiries"))[0].count, before, "Retired enquiries cannot store submissions");
  globalThis.fetch = async () => { throw new DOMException("Fixture timeout", "TimeoutError"); };
  await assert.rejects(() => uploadZohoFile(new File(["test"], "test.pdf"), { formUrl: "https://example.invalid/p/form/f/formperma/id", fieldLinkName: "FileUpload" }), /attachment could not be delivered/); checks++;
  eq(await submitToZohoFormJson("https://example.invalid/form", { test: "value" }), false, "Record timeout cannot report success");
  process.env.CMS_MAIL_MODE = "local";
  await assert.rejects(() => validateAttachment(new File(["<script>"], "pretend.png", { type: "image/png" })), /valid PDF/); checks++;
  await assert.rejects(() => validateAttachment(new File([new Uint8Array(5*1024*1024+1)], "large.pdf", { type: "application/pdf" })), /5 MB/); checks++;
  await validateAttachment(new File(["%PDF-1.7\nfixture"], "fixture.pdf", { type: "application/pdf" })); checks++;
  const fd = new FormData(); fd.append("name", "one"); fd.append("name", "two");
  await assert.rejects(() => readPublicForm(new Request(`${config.baseURL}/api/service-request`, { method: "POST", body: fd })), /Duplicate/); checks++;
  const handlers = {
    company: (await import("../../app/api/company-registration/route")).POST,
    user: (await import("../../app/api/registration/user/route")).POST,
    vendor: (await import("../../app/api/registration/vendor/route")).POST,
    service: (await import("../../app/api/service-request/route")).POST,
    booking: (await import("../../app/api/bookings/route")).POST,
  };
  for (const key of ["COMPANY","USER","VENDOR","SERVICE_REQUEST","BOOKINGS"]) process.env[`ZOHO_FORM_URL_${key}`] = `https://fixture.invalid/p/form/${key}/formperma/test`;
  const paths = {company:"company-registration",user:"registration/user",vendor:"registration/vendor",service:"service-request"};
  const multipart = (kind: keyof typeof paths, fields: Record<string,string>, files: string[]) => {
    const fd = new FormData(); for (const [key,value] of Object.entries(fields)) fd.append(key,value);
    for (const key of files) fd.append(key,new File(["%PDF-1.7 fixture"],"fixture.pdf",{type:"application/pdf"}));
    return new Request(`${config.baseURL}/api/${paths[kind]}`,{method:"POST",headers:{origin:config.baseURL},body:fd});
  };
  const company = {companyName:"Fixture",natureOfBusiness:"Software",addressLine1:"Fixture address",contactName:"Fixture",contactNumber:"9876543210",email:"fixture@example.invalid",website:"https://example.invalid",companyEmail:"fixture@example.invalid",companyPhone:"9876543210",teamSize:"5",seatsRequired:"5",areaInterest:"Fixture centre",startDate:"2026-10-01",endDate:"2026-11-01",agreeTerms:"true"};
  const user = {name:"Fixture User",phone:"9876543210",email:"fixture@example.invalid",dob:"1990-01-01",agreeTerms:"true"};
  const vendor = {vendorName:"Fixture",category:"Fixture",companyName:"Fixture",contactPersonPhone:"9876543210",contactPersonEmail:"fixture@example.invalid",companyPhone:"9876543210",companyEmail:"fixture@example.invalid",ifscCode:"TEST0001234",accountNumber:"1234567890",branchCity:"Salem",panName:"Fixture",panNumber:"ABCDE1234F",bankName:"Fixture",accountHolderName:"Fixture",companyAddress:"Fixture address",serviceSpecialization:"Fixture services",agreeTerms:"true"};
  const service = {companyName:"Fixture",personName:"Fixture",phone:"9876543210",email:"fixture@example.invalid",ticketTitle:"Fixture",branch:"SALEM TIDEL NEO",area:"Work Place",description:"Fixture request"};
  let records = 0, failField = ""; const capturedRecords: Record<string, unknown>[] = [];
  globalThis.fetch = async (input, init) => {
    if (String(input).endsWith("/records")) { records++; capturedRecords.push(JSON.parse(String(init?.body))); return Response.json({success:true}); }
    const field = new Headers(init?.headers).get("x-fieldlinkname");
    return field === failField ? Response.json({error:"fixture upload failure"},{status:502}) : Response.json({filepath:`/fixture/${field}`});
  };
  eq((await handlers.company(multipart("company",company,["companyLogo","businessCard","gstDoc"]))).status,200,"Company uploads and record submit");
  eq(capturedRecords.at(-1)?.["FileUpload-v2"]?.toString(),"/fixture/FileUpload","Company optional GST included");
  const beforeInvalidDates = records;
  const reversedDates = await handlers.company(multipart("company",{...company,startDate:"2026-11-01",endDate:"2026-10-01"},["companyLogo","businessCard"]));
  eq(reversedDates.status,400,"Company reversed date range rejected");
  eq((await reversedDates.json()).error,"End date must be on or after the start date.","Company date error is readable");
  eq((await handlers.company(multipart("company",{...company,startDate:"2026-02-31"},["companyLogo","businessCard"]))).status,400,"Company impossible calendar date rejected");
  eq(records,beforeInvalidDates,"Invalid company dates never create a provider record");
  eq((await handlers.user(multipart("user",user,["aadhaar"]))).status,200,"User uploads and record submit");
  eq(capturedRecords.at(-1)?.["FileUpload-v2"]?.toString(),"/fixture/FileUpload","User attachment included");
  eq((await handlers.vendor(multipart("vendor",vendor,["bankPassbook","gstDoc","panCard"]))).status,200,"Vendor uploads and record submit");
  eq(capturedRecords.at(-1)?.["FileUpload1-v2"]?.toString(),"/fixture/FileUpload1","Vendor PAN included");
  eq((await handlers.service(multipart("service",service,["attachment"]))).status,200,"Service attachment and record submit");
  const booking = {requestType:"booking",companyName:"Fixture",bookingPersonName:"Fixture",bookingPersonContact:"9876543210",bookingPersonEmail:"fixture@example.invalid",venue:"salem/ramakrishna-road",room:"balaji-discussion-4",purpose:"Fixture",numParticipants:"2",bookingDateTime:"2026-10-01T10:00:00+05:30",agreeTerms:true};
  const bookingRequest = (body: unknown) => new Request(`${config.baseURL}/api/bookings`,{method:"POST",headers:{"Content-Type":"application/json",origin:config.baseURL},body:JSON.stringify(body)});
  eq((await handlers.booking(bookingRequest(booking))).status,200,"Booking record submit");
  eq(capturedRecords.at(-1)?.Dropdown2,"Salem - Balaji Towers - Discussion Room - 4 Seater","Booking venue mapping preserved");
  eq(capturedRecords.at(-1)?.DateTime,"01-Oct-2026 10:00 AM","Explicit booking timezone preserved");
  eq((await handlers.booking(bookingRequest({...booking,bookingDateTime:"2026-10-01T10:00",bookingPersonEmail:" fixture@example.invalid "}))).status,200,"Picker timestamp and trimmed email accepted");
  eq(capturedRecords.at(-1)?.DateTime,"01-Oct-2026 10:00 AM","Offsetless centre time is not shifted by the server timezone");
  eq(capturedRecords.at(-1)?.Email1,"fixture@example.invalid","Booking email normalized before provider delivery");
  const beforeInvalidBooking = records;
  for (const invalid of [{bookingDateTime:"2026-02-31T10:00"},{bookingDateTime:"2026-10-01T10:00junk"},{bookingPersonContact:"letters9876543210"},{numParticipants:"10000"}]) {
    eq((await handlers.booking(bookingRequest({...booking,...invalid}))).status,400,"Invalid booking input rejected before delivery");
  }
  eq(records,beforeInvalidBooking,"Invalid bookings cannot reach the provider");
  eq((await handlers.booking(bookingRequest({...booking,requestType:"gate-pass",venue:"salem/tidel-neo",companyToVisit:"Fixture tenant"}))).status,200,"Gate pass record submit");
  eq((await handlers.booking(bookingRequest({...booking,agreeTerms:"false"}))).status,400,"String terms cannot bypass consent");
  eq((await handlers.booking(bookingRequest({...booking,bookingDateTime:"invalid"}))).status,400,"Invalid booking date rejected");
  failField = "FileUpload";
  for (const [kind, fields, files] of [["company",company,["companyLogo","businessCard","gstDoc"]],["user",user,["aadhaar"]],["vendor",vendor,["bankPassbook","gstDoc"]],["service",service,["attachment"]]] as const) {
    const before = records;
    eq((await handlers[kind](multipart(kind,fields,[...files]))).status,502,`${kind} optional attachment failure reaches visitor`);
    eq(records,before,`${kind} cannot submit a record missing the selected file`);
  }
  eq((await handlers.user(multipart("user",{...user,email:"invalid"},[]))).status,400,"Multipart email validated");
  await query("UPDATE studio_limits SET count=300 WHERE key LIKE 'public-form:%'");
  eq((await handlers.booking(bookingRequest(booking))).status, 429, "Rate limit enforced across processes");
  console.log(`${checks} public-form checks passed; all outbound requests were mocked.`);
} finally { globalThis.fetch = originalFetch; await query("DELETE FROM studio_limits WHERE key LIKE 'public-form:%'"); await pool.end(); }
