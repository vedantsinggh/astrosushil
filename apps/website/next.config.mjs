/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  output: 'standalone',
  outputFileTracingRoot: process.cwd(),
  trailingSlash: false,
  pageExtensions: ['tsx', 'ts'],
  async redirects() {
    return [
      { source: '/course', destination: '/courses', permanent: false },
      { source: '/course/', destination: '/courses', permanent: false },
      { source: '/product', destination: '/products', permanent: false },
      { source: '/product/', destination: '/products', permanent: false },
    ];
  },
};

export default nextConfig;
