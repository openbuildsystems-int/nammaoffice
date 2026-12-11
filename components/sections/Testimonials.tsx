import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { getPublicContent } from "@/lib/cms/public";
import { TestimonialRail } from "./TestimonialRail";
import { publicResourceAvailability } from "@/lib/studio/public";

export async function Testimonials() {
  const { testimonials } = await getPublicContent();
  if (!testimonials.length) return null;
  const resources = await publicResourceAvailability();
  return (
    <section id="testimonials" className="overflow-hidden bg-[#f6f3ed] py-16 md:py-24" aria-labelledby="testimonials-title">
      <div className="content-width">
        <div className="mb-8 flex flex-col justify-between gap-6 md:mb-9 md:flex-row md:items-end">
          <div>
            <p className="eyebrow">Member voices</p>
            <h2 id="testimonials-title" className="mt-4 font-display text-[clamp(2rem,3.5vw,2.8rem)] leading-[1.08] tracking-[-0.045em] text-[#1a1817]">
              Our community,<br />in their <span className="text-[#a44832]">own words.</span>
            </h2>
          </div>
          <div className="max-w-xs">
            <p className="text-[15px] leading-7 text-[#625e58]">Different teams. Shared possibilities. Hear what working at NammaOffice means to our members.</p>
            {resources["case-study"] && <Link href="/case-studies" className="mt-4 inline-flex items-center gap-2 border-b border-[#a44832]/40 pb-1 text-sm font-semibold text-[#a44832]">Explore client stories <ArrowUpRight size={17} /></Link>}
          </div>
        </div>
        <TestimonialRail testimonials={testimonials} />
      </div>
    </section>
  );
}
