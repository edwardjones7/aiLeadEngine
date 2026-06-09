/** @type {import('next').NextConfig} */
const nextConfig = {
  // The elenos.ai forms POST to /api/contact/ and /api/subscribe/ with a
  // trailing slash. Without this, Next 308-redirects those to the no-slash
  // path, which a browser CORS preflight refuses to follow ("Redirect is not
  // allowed for a preflight request"). Skipping the redirect lets the route
  // handlers serve both with and without the trailing slash.
  skipTrailingSlashRedirect: true,
  experimental: {
    serverComponentsExternalPackages: ["@prisma/client", "bcryptjs"],
  },
  eslint: {
    ignoreDuringBuilds: true,
  },
  typescript: {
    ignoreBuildErrors: true,
  },
};

export default nextConfig;
