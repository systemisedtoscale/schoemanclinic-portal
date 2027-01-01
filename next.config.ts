import type { NextConfig } from "next";

// The Content-Security-Policy is set per request in lib/supabase/proxy.ts, because it
// carries a nonce. These headers are the same for every response.
const nextConfig: NextConfig = {
  productionBrowserSourceMaps: false,
  poweredByHeader: false,
  // Photos, signatures and lab reports are uploaded through server actions: 10 MiB at most (lab reports), plus form overhead.
  experimental: { serverActions: { bodySizeLimit: "11mb" } },
  // The knowledge base reads its Markdown at request time, by a name that depends on the address: make sure the files ship.
  outputFileTracingIncludes: { "/knowledge-base/flows/[slug]": ["./content/flows/**/*"] },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), display-capture=(), geolocation=()" },
        ],
      },
      // Calls are recorded from a patient's record. The browser keeps the rule of the page that was
      // loaded first, and moving around the clinic loads no new page, so the clinic area and the sign-in
      // pages that lead to it allow the microphone and screen-share audio, on this site only. Patients use
      // the same sign-in page, so they keep it until they load a page afresh; the browser still asks each
      // person before anything is recorded. Every other page denies it. A later rule replaces the one above.
      ...["/clinic/:path*", "/login", "/two-factor", "/update-password"].map((source) => ({
        source,
        headers: [{ key: "Permissions-Policy", value: "camera=(), microphone=(self), display-capture=(self), geolocation=()" }],
      })),
    ];
  },
};

export default nextConfig;
