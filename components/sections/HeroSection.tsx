"use client";

import { HeroPoster } from "./HeroPoster";
import type { HeroPromotion } from "@/lib/studio/promotions";
import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  MapPin,
  Pause,
  Play,
  Sparkles,
  Wifi,
} from "lucide-react";
import { HeroParticles } from "@/components/ui/HeroParticles";
import { cn } from "@/lib/utils";
import { useLocationDirectory } from "@/components/providers/LocationDirectory";
import styles from "./HeroSection.module.css";

interface Slide {
  src: string;
  alt: string;
  eyebrow: string;
  caption: string;
  location: string;
  headline: { lead: string; emphasis: string; tail?: string };
  subhead: string;
}

const SLIDES: Slide[] = [
  {
    src: "/images/elevate/hero-slide-1.jpg",
    alt: "NammaOffice modern coworking interior - Salem",
    eyebrow: "Coworking · Salem",
    caption: "Designed for focused work",
    location: "Fairlands · Salem",
    headline: { lead: "Build Your Business From", emphasis: "Your City" },
    subhead:
      "Premium workspaces for startups, freelancers, and growing teams in Tier-2 & Tier-3 cities.",
  },
  {
    src: "/images/elevate/hero-slide-2.jpg",
    alt: "NammaOffice premium workspace - Trichy",
    eyebrow: "Coworking · Trichy",
    caption: "Where teams come together",
    location: "Asha Grand · Trichy",
    headline: { lead: "Where Founders Find Their", emphasis: "People" },
    subhead:
      "Join a community of entrepreneurs, freelancers, and remote teams across Tamil Nadu.",
  },
  {
    src: "/images/elevate/hero-slide-3.jpg",
    alt: "NammaOffice managed office - Tirupur",
    eyebrow: "Coworking · Tirupur",
    caption: "Built for ambitious businesses",
    location: "TIDEL NEO · Tirupur",
    headline: { lead: "Workspaces That", emphasis: "Grow", tail: "With You" },
    subhead:
      "From hot desks to managed offices - flexible plans that scale as your team does.",
  },
];

const SLIDE_MS = 7000;
const EASE = [0.16, 1, 0.3, 1] as const;

export function HeroSection({initialPromotion=null}:{initialPromotion?:HeroPromotion|null}) {
  const { cities, locations } = useLocationDirectory();
  const [expiredWindow,setExpiredWindow]=useState("");
  const windowKey=initialPromotion?`${initialPromotion.id}:${initialPromotion.data.endsAt}`:"";
  const promotion=windowKey!==expiredWindow?initialPromotion:null;
  useEffect(()=>{
    if(!initialPromotion)return;
    const expiresAt=Date.parse(initialPromotion.data.endsAt);
    if(!Number.isFinite(expiresAt))return;
    let timer:ReturnType<typeof setTimeout>;
    const expire=()=>{const remaining=expiresAt-Date.now();if(remaining<=0){setExpiredWindow(`${initialPromotion.id}:${initialPromotion.data.endsAt}`);return;}timer=setTimeout(expire,Math.min(remaining,86400000));};
    expire();return()=>clearTimeout(timer);
  },[initialPromotion]);
  const [[active, direction], setActiveDir] = useState<[number, number]>([0, 1]);
  // Two independent pause sources so they don't clobber each other: the manual
  // play/pause button owns `userPaused`; hovering the hero owns `hovering`.
  // Autoplay runs only when neither is set. (Sharing one flag made the button
  // need multiple clicks - hover events kept flipping it.)
  const [userPaused, setUserPaused] = useState(false);
  const [hovering, setHovering] = useState(false);
  const [waitingSlide, setWaitingSlide] = useState<number | null>(null);
  const [imageAttempts, setImageAttempts] = useState(() => SLIDES.map(() => 0));
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeRef = useRef(0);
  const readySlides = useRef(new Set<number>());
  const failedSlides = useRef(new Set<number>());
  const pendingSlide = useRef<[number, number] | null>(null);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  const showSlide = useCallback((idx: number, dir: number) => {
    pendingSlide.current = null;
    activeRef.current = idx;
    setWaitingSlide(null);
    setActiveDir([idx, dir]);
  }, []);

  const goTo = useCallback((idx: number, dir: number = 1) => {
    const normalized = ((idx % SLIDES.length) + SLIDES.length) % SLIDES.length;
    if (normalized === activeRef.current || readySlides.current.has(normalized)) {
      showSlide(normalized, dir);
      return;
    }
    // Keep the current scene visible until the requested background is decoded.
    pendingSlide.current = [normalized, dir];
    setWaitingSlide(normalized);
    if (failedSlides.current.delete(normalized)) {
      setImageAttempts(attempts => attempts.map((attempt, i) => i === normalized ? attempt + 1 : attempt));
    }
  }, [showSlide]);

  function imageFailed(idx: number) {
    if (!mounted.current) return;
    readySlides.current.delete(idx);
    failedSlides.current.add(idx);
    if (pendingSlide.current?.[0] === idx) {
      pendingSlide.current = null;
      setWaitingSlide(null);
    }
  }

  async function imageLoaded(idx: number, image: HTMLImageElement) {
    try { await image.decode(); } catch { if (image.isConnected) imageFailed(idx); return; }
    if (!mounted.current || !image.isConnected || !image.naturalWidth) return;
    readySlides.current.add(idx);
    failedSlides.current.delete(idx);
    const pending = pendingSlide.current;
    if (pending?.[0] === idx) showSlide(...pending);
  }

  const next = useCallback(() => {
    goTo((pendingSlide.current?.[0] ?? activeRef.current) + 1, 1);
  }, [goTo]);
  const prev = useCallback(() => {
    goTo((pendingSlide.current?.[0] ?? activeRef.current) - 1, -1);
  }, [goTo]);

  useEffect(() => {
    if (userPaused || hovering || waitingSlide !== null) return;
    timerRef.current = setTimeout(next, SLIDE_MS);
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [active, userPaused, hovering, waitingSlide, next]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.target instanceof HTMLElement) || !e.target.closest("#hero") || e.target.closest("input,textarea,select,[contenteditable=true]")) return;
      if (e.key === "ArrowRight") next();
      if (e.key === "ArrowLeft") prev();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [next, prev]);

  const slide = SLIDES[active];
  // Carousel is visually paused (progress bar frozen) when either source pauses.
  const isPaused = userPaused || hovering || waitingSlide !== null;
  const frame = promotion?.data.posterFrame ?? "auto";
  const portrait = frame === "portrait" || (frame === "auto" && !!promotion?.artwork && promotion.artwork.width / promotion.artwork.height < .85);


  return (
    <>
    <section
      id="hero"
      className={cn("relative min-h-[100svh] flex flex-col overflow-hidden bg-[var(--color-charcoal)]", promotion && styles.posterHero)}
      data-hero-layout={promotion ? "poster" : undefined}
      data-hero-orientation={promotion ? portrait ? "portrait" : "wide" : undefined}
      onPointerEnter={event => { if (event.pointerType === "mouse") setHovering(true); }}
      onPointerLeave={() => setHovering(false)}
      aria-roledescription="carousel"
      aria-busy={waitingSlide !== null}
    >
      {waitingSlide !== null && <span className="sr-only" role="status">Loading the next workspace image…</span>}
      {/* Slide images - pre-mounted siblings, opacity-only crossfade */}
      {SLIDES.map((s, i) => (
        <motion.div
          key={`img-${s.src}`}
          aria-hidden={i !== active}
          initial={false}
          animate={{ opacity: i === active ? 1 : 0 }}
          transition={{ duration: 0.7, ease: EASE }}
          className="absolute inset-0"
          style={{ willChange: "opacity" }}
        >
          <Image
            key={imageAttempts[i]}
            src={s.src}
            alt={s.alt}
            fill
            loading="eager"
            fetchPriority={i === 0 ? "high" : "low"}
            onLoad={event => void imageLoaded(i, event.currentTarget)}
            onError={() => imageFailed(i)}
            sizes="100vw"
            quality={75}
            className="object-cover"
          />
        </motion.div>
      ))}

      {/* Two-layer overlay for legibility on every slide:
          1. Base linear darken (top-bottom)
          2. Radial darken centered behind the headline + body text */}
      <div
        aria-hidden
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            "linear-gradient(180deg, rgba(8,8,10,0.82) 0%, rgba(8,8,10,0.68) 30%, rgba(8,8,10,0.72) 65%, rgba(8,8,10,0.98) 100%)",
        }}
      />
      <div
        aria-hidden
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            "radial-gradient(70% 60% at 40% 45%, rgba(8,8,10,0.55), transparent 75%)",
        }}
      />

      {/* Particle field */}
      {!promotion && <HeroParticles />}

      {promotion ? <div className={`content-width w-full ${styles.posterViewport}`}>
        <div className={styles.posterLayout} data-hero-container>
          <div className={styles.copy}>
            <p className={styles.eyebrow}>{slide.eyebrow}</p>
            <h1>{slide.headline.lead} <span>{slide.headline.emphasis}</span>{slide.headline.tail ? <> {slide.headline.tail}</> : null}</h1>
            <p className={styles.description}>{slide.subhead}</p>
          </div>
          <div className={styles.posterStage} data-hero-poster>
            <HeroPoster data={promotion.data} presentation="hero" artwork={promotion.artwork} mobileArtwork={promotion.mobileArtwork} />
          </div>
          <div className={styles.actions}>
            <Link href="/bookings" className={styles.book}>Book Now <ArrowRight size={16} aria-hidden="true" /></Link>
            <Link href="/locations" className={styles.explore}>Explore centres <ArrowRight size={16} aria-hidden="true" /></Link>
          </div>
        </div>
        <div className={styles.carouselBar} aria-label="Workspace slideshow controls">
          <span className={styles.slideCaption}>{slide.location}</span>
          <div className={styles.carouselButtons}>
            <button type="button" onClick={prev} aria-label="Previous slide"><ArrowLeft size={16} aria-hidden="true" /></button>
            {SLIDES.map((item, index) => <button type="button" className={styles.slideDot} key={item.src} onClick={() => goTo(index, index > active ? 1 : -1)} aria-label={`Go to slide ${index + 1}`} aria-current={index === active ? "true" : undefined}><span /></button>)}
            <button type="button" onClick={() => setUserPaused(paused => !paused)} aria-label={userPaused ? "Resume autoplay" : "Pause autoplay"}>{userPaused ? <Play size={15} aria-hidden="true" /> : <Pause size={15} aria-hidden="true" />}</button>
            <button type="button" onClick={next} aria-label="Next slide"><ArrowRight size={16} aria-hidden="true" /></button>
          </div>
        </div>
      </div> : <>
      {/* Nav clearance - keeps content from drifting under the fixed header on
          short viewports where flex centering would overflow upward. */}
      <div aria-hidden className="h-[132px] md:h-[148px] shrink-0 relative z-10 pointer-events-none" />

      {/* Content - `safe center` alignment centers when content fits but falls
          back to top-aligned when content would overflow upward, so the
          eyebrow never gets pushed under the navbar. */}
      <div className="relative z-10 flex-1 min-h-0 flex w-full [align-items:safe_center]">
        <div className="content-width w-full" data-hero-container>
        <div className="grid grid-cols-1 gap-6 items-center lg:grid-cols-[1.35fr_1fr] md:gap-10 lg:gap-16">
          {/* Left - copy */}
          <div className="text-left flex min-w-0 flex-col items-start max-w-[720px]">
            <AnimatePresence initial={false} mode="wait">
              <motion.div
                key={`content-${active}`}
                initial={{ opacity: 0, y: direction * 14 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: direction * -14 }}
                transition={{ duration: 0.45, ease: EASE }}
                className="flex flex-col items-start"
              >
                <div className="inline-flex items-center gap-2 h-7 px-3 rounded-full bg-white/[0.08] backdrop-blur border border-white/15 text-white text-[12px] font-semibold">
                  <Sparkles className="w-3.5 h-3.5 text-[var(--color-gold-300)]" strokeWidth={2.25} />
                  {slide.eyebrow}
                </div>

                <h1
                  className="display-xl mt-4 md:mt-5 lg:mt-6 max-w-full md:max-w-[20ch] text-white"
                  style={{ textShadow: "0 2px 16px rgba(0,0,0,0.45)" }}
                >
                  {slide.headline.lead}{" "}
                  <span className="display-italic inline-block px-[0.06em]">
                    {slide.headline.emphasis}
                  </span>
                  {slide.headline.tail ? <> {slide.headline.tail}</> : null}
                </h1>

                <p
                  className="mt-4 md:mt-5 lg:mt-6 text-[15px] md:text-[16px] lg:text-[18px] text-white/85 leading-relaxed max-w-2xl"
                  style={{ textShadow: "0 1px 10px rgba(0,0,0,0.55)" }}
                >
                  {slide.subhead}
                </p>
              </motion.div>
            </AnimatePresence>

            <ul className="mt-5 md:mt-6 lg:mt-7 flex flex-wrap items-center gap-x-2.5 gap-y-2 text-white/85 text-[12px] md:text-[13px] font-medium">
              <FeaturePill icon={<Wifi className="w-3.5 h-3.5" strokeWidth={2} />}>
                High-Speed Internet
              </FeaturePill>
              <FeaturePill icon={<MapPin className="w-3.5 h-3.5" strokeWidth={2} />}>
                Prime Locations
              </FeaturePill>
              <FeaturePill icon={<Building2 className="w-3.5 h-3.5" strokeWidth={2} />}>
                Flexible Plans
              </FeaturePill>
            </ul>

            <div className="mt-6 md:mt-7 lg:mt-8 flex flex-row items-center gap-2.5 sm:gap-3 w-full sm:w-auto">
              <Link
                href="/bookings"
                className="group inline-flex items-center justify-center gap-2 h-11 md:h-12 px-5 md:px-7 bg-[var(--color-gold)] text-white text-[13px] md:text-[14px] font-semibold rounded-full transition-all active:scale-[0.98] hover:bg-[var(--color-gold-deep)] hover:text-white hover:scale-[1.02] shadow-[var(--shadow-cta)] flex-1 sm:flex-none"
              >
                Book Now
                <ArrowRight
                  className="w-4 h-4 transition-transform group-hover:translate-x-0.5"
                  strokeWidth={2.25}
                />
              </Link>
              <Link
                href="/locations"
                className="inline-flex items-center justify-center gap-2 h-11 md:h-12 px-5 md:px-7 border border-white/30 text-white text-[13px] md:text-[14px] font-semibold rounded-full hover:bg-white/10 active:bg-white/15 transition-colors flex-1 sm:flex-none"
              >
                Explore centres
              </Link>
            </div>
          </div>

          {/* Right - floating glass cards (desktop only).
              Opacity-only fade (no transform) - `backdrop-filter` flickers /
              snaps in late when its container is being translated, so we keep
              the parent static and just fade the cards in. */}
          <motion.div
            className="hidden lg:flex flex-col gap-3 w-full max-w-[360px] ml-auto"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.5, delay: 0.15, ease: EASE }}
          >
            {/* Coverage stats - real figures + the actual city list, from data */}
            <div
              className="rounded-2xl border border-white/15 bg-white/[0.08] backdrop-blur-xl p-4 text-white"
              style={{ boxShadow: "0 20px 50px -20px rgba(0,0,0,0.5)" }}
            >
              <div className="flex items-center gap-2 mb-3">
                <MapPin className="w-3.5 h-3.5 text-white/70" strokeWidth={1.75} />
                <span className="text-[10px] uppercase tracking-[0.18em] text-white/75 font-medium">
                  Our growing network
                </span>
              </div>
              <div className="flex items-end justify-between">
                <div>
                  <div className="text-[24px] font-medium leading-none tabular-nums tracking-tight">
                    {locations.length}
                  </div>
                  <div className="mt-1 text-[12px] text-white/65">centres</div>
                </div>
                <div className="text-right">
                  <div className="text-[24px] font-medium leading-none tabular-nums tracking-tight">
                    {cities.length}
                  </div>
                  <div className="mt-1 text-[12px] text-white/65">cities</div>
                </div>
              </div>
              <div className="mt-3 pt-3 border-t border-white/10 text-[11.5px] leading-relaxed text-white/70">
                {cities.map((c) => c.name).join(" · ")}
              </div>
            </div>

            {/* What we offer - genuine workspace types from the locations data */}
            <div
              className="rounded-2xl border border-white/15 bg-white/[0.08] backdrop-blur-xl p-4 text-white"
              style={{ boxShadow: "0 20px 50px -20px rgba(0,0,0,0.5)" }}
            >
              <div className="flex items-center gap-2 mb-2.5">
                <Building2 className="w-3.5 h-3.5 text-white/70" strokeWidth={1.75} />
                <span className="text-[10px] uppercase tracking-[0.18em] text-white/75 font-medium">
                  Workspaces
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[
                  "Private cabins",
                  "Open desks",
                  "Cubicles",
                  "Meeting halls",
                  "Managed offices",
                  "Business lounge",
                ].map((w) => (
                  <span
                    key={w}
                    className="text-[11px] px-2 py-0.5 rounded-full bg-white/[0.07] border border-white/10 text-white/75"
                  >
                    {w}
                  </span>
                ))}
              </div>
            </div>

            {/* Next slide preview */}
            <button
              onClick={() => goTo((active + 1) % SLIDES.length, 1)}
              className="group rounded-2xl border border-white/15 bg-white/[0.08] backdrop-blur-xl p-3 text-left text-white overflow-hidden hover:bg-white/[0.12] transition-colors"
              style={{ boxShadow: "0 20px 50px -20px rgba(0,0,0,0.5)" }}
            >
              <div className="flex items-center gap-3">
                <div className="relative w-20 h-16 rounded-md overflow-hidden flex-shrink-0">
                  <Image
                    src={SLIDES[(active + 1) % SLIDES.length].src}
                    alt={SLIDES[(active + 1) % SLIDES.length].caption}
                    fill
                    sizes="80px"
                    className="object-cover transition-transform duration-500 group-hover:scale-110"
                  />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-[10px] uppercase tracking-[0.16em] text-white/55 mb-1">
                    Up next
                  </div>
                  <div className="text-[13px] font-medium truncate">
                    {SLIDES[(active + 1) % SLIDES.length].eyebrow}
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-white/60 group-hover:text-white group-hover:translate-x-0.5 transition-all" />
              </div>
            </button>
          </motion.div>
        </div>
        </div>
      </div>

      {/* Bottom space reservation - keeps content (esp. CTAs) clear of the
          absolutely-positioned carousel controls / mobile dots below. */}
      <div aria-hidden className="h-[56px] md:h-[150px] lg:h-[160px] shrink-0 relative z-10 pointer-events-none" />

      {/* Carousel controls */}
      <div className="absolute bottom-14 lg:bottom-16 left-1/2 -translate-x-1/2 z-20 hidden md:flex items-end gap-5 max-w-[calc(100vw-2rem)]">
        <div className="text-left mr-4 min-w-[200px]">
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-white/55">
            <span className="text-white">{String(active + 1).padStart(2, "0")}</span>
            <span className="mx-1.5">/</span>
            <span>{String(SLIDES.length).padStart(2, "0")}</span>
          </p>
          <AnimatePresence initial={false} mode="wait">
            <motion.p
              key={`cap-${active}`}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.45, ease: EASE }}
              className="mt-1.5 text-[15px] font-semibold text-white tracking-[-0.01em]"
            >
              {slide.caption}
            </motion.p>
          </AnimatePresence>
          <p className="text-[12px] text-white/80">{slide.location}</p>
        </div>

        <div className="flex items-end gap-2">
          {SLIDES.map((s, i) => {
            const isActive = i === active;
            return (
              <motion.button
                key={s.src}
                onClick={() => goTo(i, i > active ? 1 : -1)}
                aria-label={`Go to slide ${i + 1}`}
                aria-current={isActive ? "true" : undefined}
                animate={{
                  width: isActive ? 96 : 56,
                  opacity: isActive ? 1 : 0.6,
                }}
                whileHover={{ opacity: 1 }}
                transition={{ duration: 0.4, ease: EASE }}
                className={cn(
                  "relative h-14 overflow-hidden rounded-lg border",
                  isActive
                    ? "border-white shadow-[0_8px_24px_rgba(0,0,0,0.4)]"
                    : "border-white/30 hover:border-white/60"
                )}
              >
                <Image src={s.src} alt={s.caption} fill sizes="96px" quality={50} className="object-cover" />
                {isActive && (
                  <motion.span
                    key={`progress-${active}-${isPaused ? "p" : "r"}`}
                    aria-hidden
                    initial={{ scaleX: 0 }}
                    animate={{ scaleX: isPaused ? 0 : 1 }}
                    transition={{
                      duration: isPaused ? 0 : SLIDE_MS / 1000,
                      ease: "linear",
                    }}
                    className="absolute bottom-0 left-0 h-[3px] w-full bg-[var(--color-gold)] origin-left"
                  />
                )}
              </motion.button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5 ml-2">
          <ControlButton onClick={prev} label="Previous slide">
            <ArrowLeft className="w-4 h-4" strokeWidth={2.25} />
          </ControlButton>
          <ControlButton
            onClick={() => setUserPaused((p) => !p)}
            label={userPaused ? "Resume autoplay" : "Pause autoplay"}
          >
            {userPaused ? (
              <Play className="w-3.5 h-3.5" strokeWidth={2.25} />
            ) : (
              <Pause className="w-3.5 h-3.5" strokeWidth={2.25} />
            )}
          </ControlButton>
          <ControlButton onClick={next} label="Next slide">
            <ArrowRight className="w-4 h-4" strokeWidth={2.25} />
          </ControlButton>
        </div>
      </div>

      {/* Mobile dots */}
      <div className="absolute bottom-10 left-1/2 -translate-x-1/2 z-20 flex md:hidden items-center gap-1.5">
        {SLIDES.map((_, i) => (
          <motion.button
            key={i}
            onClick={() => goTo(i, i > active ? 1 : -1)}
            aria-label={`Go to slide ${i + 1}`}
            animate={{
              width: i === active ? 32 : 6,
              opacity: i === active ? 1 : 0.5,
            }}
            transition={{ duration: 0.35, ease: EASE }}
            className="h-1 rounded-full bg-white"
          />
        ))}
      </div>
      </>}
    </section>
    <MobileCitySelector />
    </>
  );
}

/**
 * Mobile-only horizontally-scrollable city chip row, sitting directly
 * under the hero. Lets visitors on small screens pick their city without
 * scrolling past the hero or hunting in the menu. Hidden on lg+ - the
 * desktop hero already has the "Explore centres" CTA on the right cluster.
 */
function MobileCitySelector() {
  const { cities } = useLocationDirectory();
  const citiesSelector = cities.map(c => ({ ...c, centres: c.centreCount }));
  return (
    <section
      aria-label="Pick your city"
      className="lg:hidden bg-[var(--color-bg)] border-b border-[var(--color-border)] py-3"
    >
      <div className="content-width">
        <p className="text-[10.5px] font-bold uppercase tracking-[0.18em] text-[var(--color-ink-secondary)] mb-2">
          Pick your city
        </p>
        <div
          className="flex gap-2 overflow-x-auto pb-1"
          style={{ scrollbarWidth: "none" }}
        >
          {citiesSelector.map((c) => (
            <Link
              key={c.slug}
              href={`/locations/${c.slug}`}
              className="shrink-0 inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-white border border-[var(--color-border)] text-[13px] font-semibold text-[var(--color-navy)] hover:border-[var(--color-gold-300)] hover:text-[var(--color-gold-deep)] transition-colors"
            >
              {c.name}
              <span className="text-[11px] font-normal text-[var(--color-ink-secondary)]">
                · {c.centres}
              </span>
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}

function ControlButton({
  onClick,
  label,
  children,
}: {
  onClick: () => void;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <motion.button
      onClick={onClick}
      aria-label={label}
      whileHover={{ scale: 1.05 }}
      whileTap={{ scale: 0.95 }}
      transition={{ duration: 0.15 }}
      className="inline-flex items-center justify-center w-10 h-10 rounded-full border border-white/25 text-white hover:bg-white/15 hover:border-white/50 transition-colors"
    >
      {children}
    </motion.button>
  );
}

function FeaturePill({
  icon,
  children,
}: {
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <li className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-white/[0.08] backdrop-blur border border-white/15 text-white/85">
      <span className="text-white">{icon}</span>
      {children}
    </li>
  );
}
