import type { Metadata, Viewport } from 'next';
import { cookies } from 'next/headers';
import {
  Sora,
  Inter,
  Noto_Sans_Devanagari,
  Noto_Sans_Telugu,
  Noto_Sans_Kannada,
  Noto_Sans_Tamil,
} from 'next/font/google';
import './globals.css';
import { I18nProvider } from '@/lib/i18n';
import { StatusBanners } from '@/components/StatusBanners';
import { DevOtpPopup } from '@/components/DevOtpPopup';
import { CustomerOrderReadyPopup } from '@/components/CustomerOrderReadyPopup';
import { OrderStatusToast } from '@/components/OrderStatusToast';
import { LANG_COOKIE_NAME, isValidLangCode } from '@/lib/cookies';
import type { LangCode } from '@/lib/types';

const sora = Sora({
  subsets: ['latin'],
  weight: ['600', '700', '800'],
  variable: '--font-sora',
  display: 'swap',
});

const inter = Inter({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-inter',
  display: 'swap',
});

const notoDevanagari = Noto_Sans_Devanagari({
  subsets: ['devanagari'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-noto-devanagari',
  display: 'swap',
});

const notoTelugu = Noto_Sans_Telugu({
  subsets: ['telugu'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-noto-telugu',
  display: 'swap',
});

const notoKannada = Noto_Sans_Kannada({
  subsets: ['kannada'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-noto-kannada',
  display: 'swap',
});

const notoTamil = Noto_Sans_Tamil({
  subsets: ['tamil'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-noto-tamil',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'BandiGo — Food Truck Platform',
  description: 'Sign in as Customer, Owner, Cashier, or Cook on BandiGo.',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#E8392E',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const cookieLang = cookies().get(LANG_COOKIE_NAME)?.value;
  const initialLang: LangCode = isValidLangCode(cookieLang) ? cookieLang : 'en';

  return (
    <html
      lang={initialLang}
      className={`${sora.variable} ${inter.variable} ${notoDevanagari.variable} ${notoTelugu.variable} ${notoKannada.variable} ${notoTamil.variable}`}
    >
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:opsz,wght,FILL,GRAD@24,400..700,0..1,0&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="min-h-screen bg-background text-on-background font-body antialiased">
        <I18nProvider initialLang={initialLang}>
          <StatusBanners />
          <OrderStatusToast />
          <DevOtpPopup />
          <CustomerOrderReadyPopup />
          {children}
        </I18nProvider>
      </body>
    </html>
  );
}
