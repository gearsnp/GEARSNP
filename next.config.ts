import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    // Disable Vercel image optimization - images are optimized at upload time
    unoptimized: true,
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '*.supabase.co',
        port: '',
        pathname: '/storage/v1/object/public/**',
      },
    ],
  },
};

export default nextConfig;
