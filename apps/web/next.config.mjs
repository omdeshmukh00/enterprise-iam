/** @type {import('next').NextConfig} */
const IDENTITY_SERVER_URL =
  process.env.IDENTITY_SERVER_URL ||
  process.env.NEXT_PUBLIC_IDENTITY_SERVER_URL ||
  'http://localhost:5000';

const nextConfig = {
  reactStrictMode: true,
  async rewrites() {
    return [
      {
        source: '/api/idp/:path*',
        destination: `${IDENTITY_SERVER_URL}/:path*`,
      },
    ];
  },
};

export default nextConfig;
