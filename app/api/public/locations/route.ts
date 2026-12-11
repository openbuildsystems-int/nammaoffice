import { getLocationDirectory } from "@/lib/studio/locations";
export async function GET() {
  return Response.json(await getLocationDirectory(), { headers: { "Cache-Control": "no-store" } });
}
