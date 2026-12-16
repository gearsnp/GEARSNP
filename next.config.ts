import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    // Images are resized/converted by Vercel and served from its CDN. Browsers never
    // download the originals from Supabase, which only serves each original about once
    // per cache period. This keeps Supabase "cached egress" within the free plan.
    //
    // Uploaded files get unique names (a timestamp), so a URL's content never changes
    // and a long cache is safe.
    minimumCacheTTL: 2678400, // 31 days
    formats: ["image/webp"],
    // A small set of widths keeps the number of transformations (Vercel's free
    // allowance) low while still covering phones, tablets and desktops.
    deviceSizes: [640, 828, 1080, 1920],
    imageSizes: [64, 128, 256, 384],
    qualities: [75],
    remotePatterns: [
      {
        protocol: "https",
        hostname: "*.supabase.co",
        port: "",
        pathname: "/storage/v1/object/public/**",
      },
    ],
  },
};

export default nextConfig;
