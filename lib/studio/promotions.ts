import "server-only";
import { cache } from "react";
import { connection } from "next/server";
import { query } from "./db";
import type { EntryData } from "./validation";
import { promotionSelectionSQL } from "./promotion-selection";

export type ArtworkDimensions = { width:number; height:number };
export type HeroPromotion = { id:string; data:EntryData; artwork?:ArtworkDimensions|null; mobileArtwork?:ArtworkDimensions|null };
function dimensions(value: unknown): ArtworkDimensions | null {
  if (!value || typeof value !== "object") return null;
  const {width,height}=value as Partial<ArtworkDimensions>;
  return typeof width==="number" && typeof height==="number" && Number.isInteger(width) && Number.isInteger(height) && width>0 && height>0 && width<=100000 && height<=100000 ? {width,height} : null;
}
export const activeHeroPromotion=cache(async():Promise<HeroPromotion|null>=>{
  await connection();
  const [promotion]=await query<HeroPromotion>(promotionSelectionSQL);
  return promotion ? {...promotion,artwork:dimensions(promotion.artwork),mobileArtwork:dimensions(promotion.mobileArtwork)} : null;
});
