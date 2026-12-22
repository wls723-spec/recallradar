/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  images: {
    // Official recall photos (CPSC) are rendered as plain <img>; no external optimizer needed.
    unoptimized: true,
  },
};

export default nextConfig;
