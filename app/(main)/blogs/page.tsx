import { ContentIndex } from "@/components/studio/PublicContent";
import { contentIndexMetadata, parseContentPage } from "@/lib/content-seo";
export const dynamic="force-dynamic";
type Props = { searchParams: Promise<{ page?: string | string[] }> };
export async function generateMetadata({searchParams}: Props) { return contentIndexMetadata("blog", parseContentPage((await searchParams).page)); }
export default async function Page({searchParams}: Props) { return <ContentIndex kind="blog" page={parseContentPage((await searchParams).page)}/>; }
