import { requirePage } from "@/lib/studio/access";
import { Shell } from "@/components/studio/Shell";
import { Activity } from "@/components/studio/Dashboard";
export const dynamic="force-dynamic";
export default async function Page(){const actor=await requirePage({superAdmin:true});return <Shell actor={actor}><Activity /></Shell>;}
