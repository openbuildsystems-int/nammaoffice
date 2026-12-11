import { requirePage } from "@/lib/studio/access";
import { studioLandingPath } from "@/lib/studio/navigation";
import { redirect } from "next/navigation";
export const dynamic="force-dynamic";
export default async function Page(){const actor=await requirePage();redirect(studioLandingPath(actor));}
