"use client";

import dynamic from "next/dynamic";

// Keep the rich-text editor and its dependencies out of content list pages.
export const EntryEditor = dynamic(
  () => import("./EntryManager").then(module => module.EntryEditor),
  {
    loading: () => (
      <div className="studio-card studio-row" role="status" aria-live="polite" aria-busy="true">
        <span className="studio-spinner" aria-hidden="true" />
        <span>Opening editor…</span>
      </div>
    ),
  },
);
