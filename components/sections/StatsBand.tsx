"use client";

import Link from "next/link";
import { motion } from "motion/react";
import { ArrowUpRight } from "lucide-react";
import { useLocationDirectory } from "@/components/providers/LocationDirectory";

/**
 * Mid-page dark accent strip - a single dark moment that breaks up the
 * cream surfaces and gives the page visual rhythm. SaaS-style stat tiles
 * with gradient borders + soft glow. Scroll-driven reveal: text fades up
 * first, then the four stat tiles cascade in with a 60ms stagger.
 */
export function StatsBand() {
  const { cities, locations } = useLocationDirectory();
  return (
    <section id="stats" className="bg-[var(--color-charcoal)] relative overflow-hidden">
      {/* Subtle dot-grid pattern - kept ONLY here (the "Built across…"
          stats band) per client preference. Masthead and footer stay
          plain matt black. */}
      <div
        aria-hidden
        className="absolute inset-0 pointer-events-none opacity-[0.18]"
        style={{
          backgroundImage:
            "radial-gradient(rgba(184,85,58,0.50) 1px, transparent 1px)",
          backgroundSize: "28px 28px",
        }}
      />
      {/* Soft gold radial glow */}
      <div
        aria-hidden
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            "radial-gradient(50% 60% at 80% 30%, rgba(184,85,58,0.16), transparent 60%), radial-gradient(40% 60% at 10% 90%, rgba(184,85,58,0.10), transparent 60%)",
        }}
      />

      <div className="content-width relative z-10 py-16 md:py-24">
        <div className="grid lg:grid-cols-[1.2fr_2fr] gap-10 lg:gap-16 items-center">
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: "-10% 0px" }}
            transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
          >
            <p
              className="text-[11px] font-semibold uppercase tracking-[0.2em]"
              style={{ color: "var(--color-gold-300)" }}
            >
              By the numbers
            </p>
            <h2 className="display-lg !text-white mt-3 leading-tight">
              Built across Tamil Nadu&apos;s
              <br />
              <span className="display-italic">fastest-growing</span> cities.
            </h2>
            <p className="mt-5 text-[15px] text-white/65 leading-relaxed max-w-md">
              {locations.length} centres across {cities.length} cities - {cities.map((c) => c.name).join(", ").replace(/, ([^,]*)$/, " and $1")}. Premium workspaces for founders, freelancers, and growing teams.
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3">
              <Link
                href="/#about"
                className="inline-flex items-center gap-1.5 text-[13.5px] font-semibold text-[var(--color-gold-300)] hover:text-[var(--color-gold)] transition-colors"
              >
                About NammaOffice
                <ArrowUpRight className="w-4 h-4" strokeWidth={2.25} />
              </Link>
              <Link
                href="/bookings"
                className="inline-flex items-center gap-1.5 text-[13.5px] font-semibold text-white/85 hover:text-white transition-colors"
              >
                Managed offices &amp; BOT
                <ArrowUpRight className="w-4 h-4" strokeWidth={2.25} />
              </Link>
            </div>
          </motion.div>

          <motion.div
            initial="hidden"
            whileInView="visible"
            viewport={{ once: true, margin: "-10% 0px" }}
            transition={{ staggerChildren: 0.06, delayChildren: 0.15 }}
            className="grid grid-cols-2 gap-3"
          >
            <Stat label="Centres" value={String(locations.length)} />
            <Stat label="Cities" value={String(cities.length)} />
          </motion.div>
        </div>
      </div>
    </section>
  );
}

function Stat({
  label,
  value,
  suffix,
  href,
  hint,
}: {
  label: string;
  value: string;
  suffix?: string;
  href?: string;
  hint?: string;
}) {
  const body = (
    <>
      <p className="font-display text-3xl md:text-4xl text-white tabular-nums leading-none">
        {value}
        {suffix && <span className="text-[var(--color-gold-300)] text-2xl">{suffix}</span>}
      </p>
      <p className="mt-3 text-[11px] font-semibold uppercase tracking-[0.18em] text-white/55">
        {label}
      </p>
      {hint && (
        <p className="mt-1 text-[10.5px] text-white/40">{hint}</p>
      )}
    </>
  );

  const cardStyle: React.CSSProperties = {
    background:
      "linear-gradient(180deg, rgba(255,255,255,0.06) 0%, rgba(255,255,255,0.02) 100%)",
    border: "1px solid rgba(255,255,255,0.10)",
    backdropFilter: "blur(12px)",
  };
  const cardClass =
    "relative rounded-2xl p-5 md:p-6 transition-all duration-300 hover:-translate-y-0.5 hover:shadow-[0_0_0_1px_rgba(184,85,58,0.6),0_0_24px_rgba(184,85,58,0.30)]";

  return (
    <motion.div
      variants={{
        hidden: { opacity: 0, y: 22, scale: 0.96 },
        visible: { opacity: 1, y: 0, scale: 1 },
      }}
      transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
    >
      {href ? (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className={cardClass + " block"}
          style={cardStyle}
        >
          {body}
        </a>
      ) : (
        <div className={cardClass} style={cardStyle}>
          {body}
        </div>
      )}
    </motion.div>
  );
}
