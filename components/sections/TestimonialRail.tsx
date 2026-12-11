"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, MapPin, Quote, X } from "lucide-react";
import styles from "./Testimonials.module.css";

type Testimonial = { id: string; quote: string; name: string; role: string; company: string; centre: string };
const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join("");

function QuoteCard({ testimonial: t, index, total, read }: { testimonial: Testimonial; index: number; total: number; read: (t: Testimonial) => void }) {
  const quote = useRef<HTMLQuoteElement>(null);
  const [overflow, setOverflow] = useState(false);
  useEffect(() => {
    const element = quote.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setOverflow(element.scrollHeight > element.clientHeight + 1));
    observer.observe(element);
    return () => observer.disconnect();
  }, [t.quote]);
  return <figure className={styles.card} role="group" aria-roledescription="slide" aria-label={`${index + 1} of ${total}`}>
    <div className={styles.cardTop}><Quote size={27} strokeWidth={1.6} aria-hidden /><span>Our community</span></div>
    <blockquote ref={quote} className={styles.quote}>{t.quote}</blockquote>
    {overflow && <button className={styles.read} onClick={() => read(t)} aria-haspopup="dialog">Read full testimonial <ArrowRight size={14} aria-hidden /></button>}
    <figcaption className={styles.identity}>
      <span className={styles.avatar} aria-hidden>{initials(t.name)}</span>
      <div><p className={styles.name}>{t.name}</p><p className={styles.byline}>{[t.role, t.company].filter(Boolean).join(" · ")}</p></div>
    </figcaption>
    <div className={styles.centre}>{t.centre && <><MapPin size={13} aria-hidden /><span>{t.centre}</span></>}</div>
  </figure>;
}

export function TestimonialRail({ testimonials }: { testimonials: Testimonial[] }) {
  const rail = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const [range, setRange] = useState({ first: 1, last: 1, scrollable: false });
  const [selected, setSelected] = useState<Testimonial | null>(null);
  useEffect(() => {
    const container = rail.current;
    if (!container) return;
    function update() {
      if (!container) return;
      const cards = Array.from(container.children) as HTMLElement[];
      const visible = cards.map((card, i) => ({ card, i })).filter(({ card }) => Math.min(card.offsetLeft + card.offsetWidth, container.scrollLeft + container.clientWidth) - Math.max(card.offsetLeft, container.scrollLeft) > card.offsetWidth / 2);
      setRange({ first: (visible[0]?.i ?? 0) + 1, last: (visible.at(-1)?.i ?? 0) + 1, scrollable: container.scrollWidth > container.clientWidth + 4 });
    }
    const observer = new ResizeObserver(update);
    observer.observe(container);
    container.addEventListener("scroll", update, { passive: true });
    update();
    return () => { observer.disconnect(); container.removeEventListener("scroll", update); };
  }, [testimonials.length]);
  useEffect(() => {
    const element = dialog.current;
    if (!selected || !element) return;
    element.showModal();
    const overflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    return () => { element.close(); document.documentElement.style.overflow = overflow; opener.current?.focus({ preventScroll: true }); };
  }, [selected]);
  function move(direction: number) {
    const container = rail.current;
    const card = container?.firstElementChild as HTMLElement | null;
    if (!container || !card) return;
    const max = container.scrollWidth - container.clientWidth;
    const wrap = direction > 0 ? container.scrollLeft >= max - 4 : container.scrollLeft <= 4;
    const step = card.offsetWidth + parseFloat(getComputedStyle(container).columnGap);
    container.scrollTo({ left: wrap ? direction > 0 ? 0 : max : container.scrollLeft + direction * step, behavior: wrap || window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
  }
  return <div role="region" aria-roledescription="carousel" aria-label="Client testimonials">
    <div ref={rail} id="testimonial-quotes" tabIndex={0} className={styles.rail} aria-label="Testimonial cards. Use left and right arrow keys to browse." onKeyDown={e => {
      if (e.target !== e.currentTarget || !["ArrowLeft", "ArrowRight"].includes(e.key)) return;
      e.preventDefault(); move(e.key === "ArrowLeft" ? -1 : 1);
    }}>
      {testimonials.map((t, index) => <QuoteCard key={t.id} testimonial={t} index={index} total={testimonials.length} read={t => { opener.current = document.activeElement as HTMLElement; setSelected(t); }} />)}
    </div>
    <div className={styles.footer}>
      <p className={styles.count} aria-live="polite" aria-atomic="true"><strong>{range.first}{range.last > range.first ? `–${range.last}` : ""}</strong> of {testimonials.length} testimonials</p>
      {range.scrollable && <><div className={styles.progress} aria-hidden><span style={{ width: `${(range.last - range.first + 1) / testimonials.length * 100}%`, left: `${(range.first - 1) / testimonials.length * 100}%` }} /></div>
        <div className={styles.controls}>{[-1, 1].map(direction => <button key={direction} aria-label={direction < 0 ? "Previous testimonial" : "Next testimonial"} aria-controls="testimonial-quotes" onClick={() => move(direction)}>{direction < 0 ? <ArrowLeft size={19} /> : <ArrowRight size={19} />}</button>)}</div></>}
    </div>
    <dialog data-lenis-prevent ref={dialog} className={styles.dialog} aria-labelledby="testimonial-reader-name" onCancel={() => setSelected(null)} onClick={e => { if (e.target === e.currentTarget) { const r = e.currentTarget.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) setSelected(null); } }}>
      {selected && <><button autoFocus className={styles.close} aria-label="Close testimonial" onClick={() => setSelected(null)}><X size={22} /></button><Quote className={styles.readerMark} size={34} aria-hidden /><blockquote className={styles.fullQuote}>{selected.quote}</blockquote><p className={styles.name} id="testimonial-reader-name">{selected.name}</p><p className={styles.byline}>{[selected.role, selected.company, selected.centre].filter(Boolean).join(" · ")}</p></>}
    </dialog>
  </div>;
}
