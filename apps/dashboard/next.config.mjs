/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: ['@identityhub/shared-types', '@identityhub/ui'],
  async rewrites() {
    const idpTarget = (process.env.IDENTITY_SERVER_URL || 'http://127.0.0.1:5000').replace(/\/$/, '');
    return [
      {
        source: '/api/idp/:path*',
        destination: `${idpTarget}/:path*`,
      },
    ];
  },
};

export default nextConfig;
