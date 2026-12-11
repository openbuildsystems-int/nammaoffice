// The public franchise page uses direct contact links. Retire the old form
// endpoint explicitly so stale clients cannot collect data or send mail.
export async function POST() {
  return Response.json(
    { error: "Online franchise enquiries are no longer accepted. Please use the contact links on the franchise page." },
    { status: 410, headers: { "Cache-Control": "no-store" } },
  );
}
