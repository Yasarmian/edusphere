import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Next.js only reads .env files inside this app's folder. Load the project's root .env too,
// so NEXT_PUBLIC_* links (website <-> dashboard) and INTERNAL_API_URL come from one place.
// Values already set in the environment (Docker, CI) win.
const rootEnv = resolve(dirname(fileURLToPath(import.meta.url)), '../../.env');
if (existsSync(rootEnv)) {
  for (const line of readFileSync(rootEnv, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!m || process.env[m[1]] !== undefined) continue;
    let v = m[2];
    if (/^(['"]).*\1$/.test(v)) v = v.slice(1, -1);
    process.env[m[1]] = v;
  }
}

/** @type {import('next').NextConfig} */
const api = process.env.INTERNAL_API_URL || 'http://localhost:4000/api/v1';
const apiOrigin = api.replace(/\/api\/v1\/?$/, '');
const nextConfig = {
  reactStrictMode: true,
  // The self-contained build is only needed for the Docker image (set in web.Dockerfile).
  // It creates symlinks, which Windows blocks for normal users, so local builds skip it.
  output: process.env.NEXT_OUTPUT_STANDALONE === '1' ? 'standalone' : undefined,
  transpilePackages: ['@edusphere/ui', '@edusphere/validation'],
  poweredByHeader: false,
  images: { unoptimized: true },
  // Browser forms post to the same origin; Next proxies them to the API.
  async rewrites() {
    return [
      { source: '/api/v1/:path*', destination: `${apiOrigin}/api/v1/:path*` },
      { source: '/files/:path*', destination: `${apiOrigin}/files/:path*` },
    ];
  },
  async headers() {
    return [{ source: '/:path*', headers: [
      { key: 'X-Content-Type-Options', value: 'nosniff' }, { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' }, { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
    ] }];
  },
};
export default nextConfig;
