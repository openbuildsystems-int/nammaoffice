import { requirePage } from "@/lib/studio/access";
import { Shell } from "@/components/studio/Shell";
import { MediaLibrary } from "@/components/studio/MediaLibrary";
export const dynamic="force-dynamic";
export default async function Page(){const actor=await requirePage({module:"media"});return <Shell actor={actor}><div className="studio-heading"><div><h1>Media library</h1><p className="studio-muted">Reuse photos and logos you have already uploaded. You can also upload directly while editing content; visiting this library is optional.</p></div></div><MediaLibrary /></Shell>;}
