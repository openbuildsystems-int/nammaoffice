import { publicResourceAvailability } from "@/lib/studio/public";
export async function GET() {
  return Response.json(await publicResourceAvailability(), { headers: { "Cache-Control": "no-store" } });
}
