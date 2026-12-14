/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "standalone",
  transpilePackages: ["@studyyatra/shared"],
  eslint: {
    ignoreDuringBuilds: true,
  },
};

export default nextConfig;
