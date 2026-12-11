import { requirePage } from "@/lib/studio/access";
import { Shell } from "@/components/studio/Shell";
import { Team } from "@/components/studio/Account";
export const dynamic="force-dynamic";
export default async function Page(){const actor=await requirePage({superAdmin:true});return <Shell actor={actor}><Team actor={actor}/></Shell>;}
