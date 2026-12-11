import { InitiativePage } from "@/components/explore/InitiativePage";
import { pageMetadata } from "@/lib/seo";
export const metadata = pageMetadata({ title: "SheRise — Workspaces for Women", description: "A space for women to work, build and lead. Explore SheRise, NammaOffice’s workspace initiative for founders, independent professionals and women-led teams.", path: "/sherise", image: { url: "/images/explore/sherise-workspace.webp", alt: "SheRise workspace concept" } });
export default function Page() { return <InitiativePage initiative="sherise" />; }
