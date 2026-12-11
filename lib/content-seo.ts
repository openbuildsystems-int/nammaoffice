import type { Metadata } from "next";
import type { PublicEntry } from "./studio/public";
import { DEFAULT_SOCIAL_IMAGE } from "./seo";
export type ArticleKind = "blog" | "news" | "case-study";
export const contentPaths = { blog: "blogs", news: "news", "case-study": "case-studies" };
export const contentLabels = { blog: "Blogs", news: "News & Videos", "case-study": "Client Stories" };
const descriptions = {
  blog: "Ideas, practical guides and community stories about coworking, building a business and finding your workspace at NammaOffice.",
  news: "The latest NammaOffice news, centre updates, community events and videos from our growing workspace community.",
  "case-study": "Meet the teams at NammaOffice. Read client stories about their workspace challenges, solutions and business journeys.",
};
export const absoluteURL = (path: string) => new URL(path, "https://nammaoffice.com").href;
export const parseContentPage = (value?: string | string[]) => typeof value === "string" && /^\d+$/.test(value) ? Math.max(1, Math.min(10000, Number(value))) : 1;
export const contentPageURL = (kind: ArticleKind, page = 1) => `/${contentPaths[kind]}${page > 1 ? `?page=${page}` : ""}`;
export function contentIndexMetadata(kind: ArticleKind, page = 1): Metadata {
  const title = `${contentLabels[kind]}${page > 1 ? ` — Page ${page}` : ""}`;
  const description = descriptions[kind];
  return { title, description, alternates: { canonical: contentPageURL(kind, page) },
    openGraph: { type: "website", siteName: "NammaOffice", locale: "en_IN", title, description, url: contentPageURL(kind, page), images: [DEFAULT_SOCIAL_IMAGE] },
    twitter: { card: "summary_large_image", title, description, images: [DEFAULT_SOCIAL_IMAGE] } };
}
export function publicationDate(entry: PublicEntry) {
  return entry.data.date ? `${entry.data.date}T00:00:00+05:30` : new Date(entry.first_published_at || entry.published_at).toISOString();
}
export function articleSchema(entry: PublicEntry) {
  const d = entry.data;
  const url = absoluteURL(`/${contentPaths[entry.kind as ArticleKind]}/${d.slug}`);
  return { "@context": "https://schema.org", "@type": entry.kind === "news" ? "NewsArticle" : entry.kind === "blog" ? "BlogPosting" : "Article",
    "@id": `${url}#article`, url, mainEntityOfPage: { "@type": "WebPage", "@id": url }, headline: d.title, description: d.excerpt,
    image: d.coverMediaId ? [absoluteURL(`/media/${d.coverMediaId}/display`)] : undefined,
    datePublished: publicationDate(entry), dateModified: new Date(entry.published_at).toISOString(),
    author: d.authorName ? { "@type": "Person", name: d.authorName } : { "@type": "Organization", "@id": "https://nammaoffice.com/#organization", name: "NammaOffice", url: "https://nammaoffice.com" },
    publisher: { "@type": "Organization", "@id": "https://nammaoffice.com/#organization", name: "NammaOffice", url: "https://nammaoffice.com", logo: { "@type": "ImageObject", url: absoluteURL("/images/logo.png") } }, inLanguage: "en-IN" };
}
export function metadataForArticle(entry: PublicEntry): Metadata {
  const d = entry.data, title = d.seoTitle || d.title, description = d.seoDescription || d.excerpt;
  const path = `/${contentPaths[entry.kind as ArticleKind]}/${d.slug}`;
  const images = [d.coverMediaId ? { url: `/media/${d.coverMediaId}/display`, alt: d.coverAlt } : { url: "/og-default.jpg", alt: "NammaOffice coworking spaces" }];
  return { title, description, alternates: { canonical: path }, authors: d.authorName ? [{ name: d.authorName }] : undefined,
    openGraph: { type: "article", siteName: "NammaOffice", locale: "en_IN", title, description, url: path, images, publishedTime: publicationDate(entry), modifiedTime: new Date(entry.published_at).toISOString(), authors: d.authorName ? [d.authorName] : undefined },
    twitter: { card: "summary_large_image", title, description, images } };
}
