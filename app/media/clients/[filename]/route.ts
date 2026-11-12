import { promises as fs } from "node:fs";
import path from "node:path";
import { clientDataDir } from "@/lib/admin/store";

export const runtime = "nodejs";

export async function GET(_request: Request, { params }: { params: Promise<{ filename: string }> }) {
  const { filename } = await params;
  if (!/^[a-z0-9-]+\.webp$/.test(filename)) return new Response(null, { status: 404 });
  try {
    const bytes = await fs.readFile(path.join(clientDataDir(), "images", filename));
    return new Response(new Uint8Array(bytes), { headers: {
      "Content-Type": "image/webp",
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    } });
  } catch (error) {
    return new Response(null, { status: (error as NodeJS.ErrnoException).code === "ENOENT" ? 404 : 500 });
  }
}
