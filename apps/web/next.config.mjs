/** @type {import('next').NextConfig} */
const IDENTITY_SERVER_URL =
  process.env.IDENTITY_SERVER_URL ||
  process.env.NEXT_PUBLIC_IDENTITY_SERVER_URL ||
  'http://127.0.0.1:5000';

const nextConfig = {
  reactStrictMode: true,
  transpilePackages: ['@identityhub/shared-types', '@identityhub/ui'],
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
