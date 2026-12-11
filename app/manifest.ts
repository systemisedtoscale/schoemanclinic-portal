import type { MetadataRoute } from "next";

import { emailTheme } from "@/lib/email/theme";

const { colour } = emailTheme;

/**
 * Clinic Hub as an app on a phone or computer: "Add to Home Screen" opens it full screen with its own
 * icon (Dr Schoeman, 11 December 2026). Colours come from the design tokens' hex values.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Clinic Hub · The Schoeman Clinic",
    short_name: "Clinic Hub",
    description: "The Schoeman Clinic's portal for patients and the clinic team.",
    start_url: "/",
    scope: "/",
    lang: "en-GB",
    display: "standalone",
    background_color: colour.surface,
    theme_color: colour.surface,
    icons: [
      { src: "/brand/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/brand/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    ],
  };
}
