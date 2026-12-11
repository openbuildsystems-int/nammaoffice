import { notFound } from "next/navigation";
import { requirePage } from "@/lib/studio/access";
import { getEntry, listEntries } from "@/lib/studio/entries";
import { uuid } from "@/lib/studio/validation";
import { Shell } from "@/components/studio/Shell";
import { EntryList } from "@/components/studio/EntryList";
import { EntryEditor } from "@/components/studio/EntryEditorLoader";
export const dynamic = "force-dynamic";
export default async function Page({ searchParams }: { searchParams: Promise<{ edit?: string; new?: string }> }) {
  const actor = await requirePage({ module: "opportunities", returnTo: "/admin/opportunities/talent" });
  const params = await searchParams;
  let entry = null;
  if (params.edit) {
    if (!uuid.safeParse(params.edit).success) notFound();
    entry = await getEntry(actor, params.edit).catch(error => { if (error.status === 404) notFound(); throw error; });
    if (entry.kind !== "opportunity") notFound();
  }
  return <Shell actor={actor}>{params.edit || params.new ? <EntryEditor kind="opportunity" initial={entry} actor={actor} key={params.edit || "new"} /> : <EntryList kind="opportunity" actor={actor} initial={await listEntries(actor, "opportunity")} />}</Shell>;
}
