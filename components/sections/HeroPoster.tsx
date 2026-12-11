import styles from "./HeroPoster.module.css";
import type { EntryData } from "@/lib/studio/validation";
import type { CSSProperties } from "react";

type ArtworkSize = { width:number; height:number };
export function HeroPoster({data,preview=false,presentation="card",artwork:artworkSize,mobileArtwork}:{data:EntryData;preview?:boolean;presentation?:"card"|"hero";artwork?:ArtworkSize|null;mobileArtwork?:ArtworkSize|null}) {
  const Heading="h2";
  const hero=presentation==="hero";
  const frame=data.posterFrame??"auto";
  const ratio=frame==="portrait"?"3 / 4":frame==="square"?"1 / 1":frame==="landscape"?"16 / 9":undefined;
  const frameRatio=frame==="portrait"?.75:frame==="square"?1:frame==="landscape"?16/9:undefined;
  const artworkRatio=frameRatio??(artworkSize?artworkSize.width/artworkSize.height:1);
  const mobileRatio=frameRatio??(data.mobileMediaId&&mobileArtwork?mobileArtwork.width/mobileArtwork.height:artworkRatio);
  const viewportStyle={"--artwork-ratio":artworkRatio,"--mobile-artwork-ratio":mobileRatio} as CSSProperties;
  const fit=ratio?(data.posterFit??"contain"):"contain";
  const artwork=data.coverMediaId?<picture className="flex h-full w-full justify-center">
    {data.mobileMediaId&&<source media="(max-width: 639px)" srcSet={`/media/${data.mobileMediaId}/display`} width={mobileArtwork?.width} height={mobileArtwork?.height}/>}
    <img src={`/media/${data.coverMediaId}/display`} alt={data.coverAlt||data.title||"Featured NammaOffice poster"} width={artworkSize?.width} height={artworkSize?.height} fetchPriority={preview?"auto":"high"} className={styles.artwork} style={{width:ratio||hero?"100%":"auto",height:ratio||hero?"100%":"auto",maxHeight:ratio||hero?undefined:"var(--poster-height)",objectFit:fit,objectPosition:ratio?`${data.posterPositionX??50}% ${data.posterPositionY??50}%`:"50% 50%"}}/>
  </picture>:<div className="flex h-80 items-center justify-center text-slate-400">Choose a poster to preview</div>;
  const media=<div className={styles.frame} style={{aspectRatio:ratio,maxWidth:ratio&&!hero?`calc(var(--poster-height) * ${frame==="portrait"?0.75:frame==="square"?1:16/9})`:undefined}}><div className={ratio||hero?"absolute inset-0":""}>
    {data.imageOnly&&data.ctaUrl&&!preview?<a className={styles.posterLink} href={data.ctaUrl} aria-label={data.ctaLabel||data.coverAlt||data.title||"Find out more about this poster"}>{artwork}</a>:artwork}
  </div></div>;
  return <aside aria-label="Featured event" className={`${styles.card} ${hero?styles.hero:""} ${data.imageOnly?styles.imageOnly:"bg-white text-slate-900"}`}>
    {data.imageOnly&&<Heading className="sr-only">{data.title||"Featured event"}</Heading>}
    {hero?<div className={styles.viewport} style={viewportStyle}>{media}</div>:media}
    {!data.imageOnly&&<div className={`${styles.details} flex flex-col justify-center p-5`}>
      <p className="text-xs font-semibold uppercase tracking-[0.2em] text-amber-800">What’s happening</p>
      <Heading className="mt-2 text-xl font-semibold leading-tight tracking-tight text-slate-900">{data.title||"Your event title"}</Heading>
      {data.excerpt&&<p className="mt-2 text-sm leading-relaxed text-slate-600">{data.excerpt}</p>}
      <div className="mt-4 flex flex-col items-start gap-5">
        {data.ctaUrl&&data.ctaLabel&&(preview?<span className="rounded-full bg-slate-900 px-6 py-3 text-sm font-semibold text-white">{data.ctaLabel}</span>:<a href={data.ctaUrl} className="rounded-full bg-slate-900 px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-slate-700">{data.ctaLabel}<span aria-hidden> ↗</span></a>)}
        {data.coverMediaId&&<a href={`/media/${data.coverMediaId}/display`} target="_blank" rel="noopener noreferrer" className="text-sm font-medium text-slate-600 underline underline-offset-4">View full poster<span className="sr-only"> (opens in a new tab)</span></a>}
      </div>
    </div>}
  </aside>;
}
