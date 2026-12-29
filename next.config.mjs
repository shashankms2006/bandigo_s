/** @type {import('next').NextConfig} */
const nextConfig = {
  images: {
    unoptimized: true,
  },
  env: {
    OTP_PROVIDER:
      process.env.OTP_PROVIDER ||
      (process.env.NODE_ENV === 'production' ? 'fast2sms' : 'console'),
  },
};

export default nextConfig;
