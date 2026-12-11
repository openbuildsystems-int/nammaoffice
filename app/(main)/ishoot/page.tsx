import { InitiativePage } from "@/components/explore/InitiativePage";
import { pageMetadata } from "@/lib/seo";
export const metadata = pageMetadata({ title: "iShoot — Podcast & Live Commerce Studio", description: "Make room for your next story at iShoot by NammaOffice. Enquire about studio sessions for podcasts, interviews, brand conversations and live commerce.", path: "/ishoot", image: { url: "/images/explore/ishoot-studio.webp", alt: "iShoot podcast studio concept" } });
export default function Page() { return <InitiativePage initiative="ishoot" />; }
