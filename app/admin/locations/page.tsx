import { requirePage } from "@/lib/studio/access";
import { Shell } from "@/components/studio/Shell";
import { EntryList } from "@/components/studio/EntryList";
import { EntryEditor } from "@/components/studio/EntryEditorLoader";
import { getEntry, listEntries } from "@/lib/studio/entries";
import { getLocationDirectory } from "@/lib/studio/locations";
import { uuid } from "@/lib/studio/validation";
import { notFound } from "next/navigation";
export const dynamic = "force-dynamic";
export default async function Page({ searchParams }: { searchParams: Promise<{ edit?: string; new?: string }> }) {
  const actor = await requirePage({module:"locations"});
  const p = await searchParams;
  let entry = null;
  if (p.edit) {
    if (!uuid.safeParse(p.edit).success) notFound();
    try { entry = await getEntry(actor,p.edit); } catch { notFound(); }
    if (entry.kind !== "location") notFound();
  }
  const { cities } = p.edit || p.new ? await getLocationDirectory() : { cities: [] };
  return <Shell actor={actor}>{p.edit || p.new ? <EntryEditor kind="location" initial={entry} actor={actor} cityOptions={cities.map(c => ({ name: c.name, slug: c.slug }))} key={p.edit || "new"} /> : <EntryList kind="location" key="location" initial={await listEntries(actor,"location")} actor={actor} />}</Shell>;
}
