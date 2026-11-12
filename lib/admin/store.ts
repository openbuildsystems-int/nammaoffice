import { promises as fs } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { Client } from "@/lib/data/clients";
import committed from "@/lib/data/clients.json";

/** Hostinger stores the manifest, artwork and originals on a persistent volume. */
export const clientDataDir = () => process.env.CLIENT_DATA_DIR || path.join(process.cwd(), ".local", "clients");
export const canWrite = Boolean(process.env.CLIENT_DATA_DIR) || process.env.NODE_ENV !== "production";
const manifestPath = () => path.join(clientDataDir(), "manifest.json");
const validId = (id: string) => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id);

export async function readClientsStrict(): Promise<Client[]> {
  try {
    const clients: unknown = JSON.parse(await fs.readFile(manifestPath(), "utf8"));
    if (!Array.isArray(clients) || !clients.every((client) => client && typeof client.id === "string" && typeof client.logo === "string" && typeof client.name === "string")) {
      throw new Error("Invalid client manifest");
    }
    return clients as Client[];
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return committed as Client[];
    throw error;
  }
}

/** Rendering may fall back; mutations must never overwrite an unreadable list. */
export async function readClients(): Promise<Client[]> {
  try { return await readClientsStrict(); } catch { return committed as Client[]; }
}

// One Node process owns this volume. Serialize read/modify/write operations.
let pending: Promise<unknown> = Promise.resolve();
function mutate<T>(operation: () => Promise<T>): Promise<T> {
  const result = pending.then(operation);
  pending = result.catch(() => undefined);
  return result;
}

async function writeClients(clients: Client[]) {
  await fs.mkdir(clientDataDir(), { recursive: true });
  const temporary = `${manifestPath()}.${randomUUID()}.tmp`;
  const sorted = [...clients].sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
  try {
    await fs.writeFile(temporary, JSON.stringify(sorted, null, 2) + "\n", { mode: 0o600, flag: "wx" });
    await fs.rename(temporary, manifestPath());
  } finally {
    await fs.rm(temporary, { force: true });
  }
}

export async function saveLogo(entry: Client, webp: Buffer, source?: { bytes: Buffer; ext: string }) {
  if (!canWrite) throw new Error("Client storage is not configured");
  if (!validId(entry.id)) throw new Error("Invalid client identifier");
  return mutate(async () => {
    const clients = await readClientsStrict();
    // Immutable names keep image caches from hiding replacement artwork.
    const filename = `${entry.id}-${randomUUID()}.webp`;
    const images = path.join(clientDataDir(), "images");
    await fs.mkdir(images, { recursive: true });
    await fs.writeFile(path.join(images, filename), webp, { mode: 0o600, flag: "wx" });
    if (source) {
      const originals = path.join(clientDataDir(), "originals");
      await fs.mkdir(originals, { recursive: true });
      const ext = /^[a-z0-9]{1,10}$/.test(source.ext) ? source.ext : "bin";
      await fs.writeFile(path.join(originals, `${filename}.${ext}`), source.bytes, { mode: 0o600, flag: "wx" });
    }
    const stored = { ...entry, logo: `/media/clients/${filename}` };
    await writeClients([...clients.filter((client) => client.id !== entry.id), stored]);
    return stored;
  });
}

export async function removeLogo(id: string) {
  if (!canWrite) throw new Error("Client storage is not configured");
  if (!validId(id)) return false;
  return mutate(async () => {
    const clients = await readClientsStrict();
    if (!clients.some((client) => client.id === id)) return false;
    await writeClients(clients.filter((client) => client.id !== id));
    // Retain immutable images and originals for recovery and cached pages.
    return true;
  });
}
