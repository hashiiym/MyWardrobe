import type { Metadata, Viewport } from 'next';
import { GeistSans } from 'geist/font/sans';
import { GeistMono } from 'geist/font/mono';
import { WardrobeSessionProvider } from '@/components/providers/WardrobeSessionProvider';
import { ServiceWorkerRegister } from '@/components/pwa/ServiceWorkerRegister';
import './globals.css';

export const metadata: Metadata = {
  title: {
    default: 'My Wardrobe',
    template: '%s — My Wardrobe',
  },
  description:
    'Your personal college outfit studio. Digitize your wardrobe, swipe tops and bottoms independently, and plan your week.',
  applicationName: 'My Wardrobe',
  icons: {
    icon: [
      { url: '/assets/brand/favicon.ico' },
      { url: '/assets/brand/app-icon-dark-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/assets/brand/app-icon-dark-512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: [{ url: '/assets/brand/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'My Wardrobe',
  },
};

export const viewport: Viewport = {
  themeColor: '#050505',
  colorScheme: 'dark',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable} dark`}>
      <body className="bg-[#050505] text-[#FAFAFA] antialiased">
        <ServiceWorkerRegister />
        <WardrobeSessionProvider>{children}</WardrobeSessionProvider>
      </body>
    </html>
  );
}
