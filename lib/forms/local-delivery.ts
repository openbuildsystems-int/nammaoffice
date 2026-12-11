import { promises as fs } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { dataDir } from "@/lib/studio/config";
export async function recordLocalDelivery(kind: string, payload: unknown, id: string = randomUUID()) {
  const directory = path.join(dataDir(), "form-outbox");
  await fs.mkdir(directory, { recursive: true, mode: 0o700 });
  await fs.writeFile(path.join(directory, `${id}.json`), JSON.stringify({ kind, at: new Date().toISOString(), payload }, null, 2), { mode: 0o600 });
  return id;
}
