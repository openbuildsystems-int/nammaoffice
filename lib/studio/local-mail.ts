import { promises as fs } from "node:fs";
import path from "node:path";

export type LocalMail = { kind?: string; to: string; subject: string; url?: string; createdAt: string };

/** The development outbox contains both timestamp and idempotency-key filenames. */
export async function readLocalMail(directory: string, permitted: ReadonlySet<string> | null): Promise<LocalMail[]> {
  const files = await fs.readdir(directory).catch(() => []);
  const messages = await Promise.all(files.filter(file => file.endsWith(".json")).sort().map(async file => {
    const message = JSON.parse(await fs.readFile(path.join(directory, file), "utf8")) as LocalMail;
    return { kind: message.kind, to: message.to, subject: message.subject, url: message.url, createdAt: message.createdAt };
  }));
  return messages
    .filter(message => !permitted || permitted.has(message.to.toLowerCase()))
    .sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt))
    .slice(0, 20);
}
