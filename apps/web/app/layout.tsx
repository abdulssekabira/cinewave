import type { Metadata, Viewport } from 'next';
import Link from 'next/link';
import { HelpLine } from '@/components/HelpLine';
import { Header } from '@/components/Header';
import { NewEpisodePopup } from '@/components/NewEpisodePopup';
import { ChatPostPopup } from '@/components/ChatPostPopup';
import { COMPANY } from '@/lib/site';
import '@fontsource/bebas-neue/400.css';
import '@fontsource-variable/inter';
import './globals.css';
import { Analytics } from '@vercel/analytics/next';
import { HolidayPopup } from '@/components/HolidayGreeting';

export const metadata: Metadata = {
  metadataBase: new URL('https://www.glemovies.com'),
  title: { default: 'GLE Movies – Watch VJ movies & series online', template: '%s · GLE Movies' },
  description: 'Watch and download the latest VJ translated movies and series – VJ Junior, Ice P, Emmy, Ulio and more. Stream on your phone, laptop or TV, or get the GLE Movies Android app.',
  applicationName: 'GLE Movies',
  openGraph: {
    type: 'website',
    siteName: 'GLE Movies',
    url: 'https://www.glemovies.com',
    title: 'GLE Movies – Watch VJ movies & series online',
    description: 'The latest VJ translated movies and series. Stream or download on the GLE Movies app.',
    images: [{ url: '/apple-icon.png', width: 180, height: 180, alt: 'GLE Movies' }],
  },
  // Google Search Console ownership (needed for the Google Play developer account).
  verification: { google: 'PduBbvCVygFNB9M1VnUJzKfaIB7BO-PSJzF_QKddahY' },
};

export const viewport: Viewport = {
  themeColor: '#0b0b0d',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        {/* Tells Google the site's name and logo (shown in search results) */}
        <script
          type="application/ld+json"
          // eslint-disable-next-line react/no-danger
          dangerouslySetInnerHTML={{ __html: JSON.stringify([
            { '@context': 'https://schema.org', '@type': 'WebSite', name: 'GLE Movies', alternateName: 'GLE', url: 'https://www.glemovies.com/' },
            { '@context': 'https://schema.org', '@type': 'Organization', name: 'GLE Movies', url: 'https://www.glemovies.com/', logo: 'https://www.glemovies.com/icon.png' },
          ]) }}
        />
        <Header />
        <main>{children}</main>
        <NewEpisodePopup />
        <HolidayPopup />
        <ChatPostPopup />
        <footer className="site-footer">
          <span>© {new Date().getFullYear()} GLE Movies · by {COMPANY}</span>
          <Link href="/plans">Plans</Link>
          <Link href="/app">Get the Android app</Link>
          <Link href="/terms">Terms</Link>
          <Link href="/privacy">Privacy</Link>
          <Link href="/refunds">Refunds</Link>
          <Link href="/copyright">Copyright &amp; takedown</Link>
          <Link href="/contact">Contact &amp; help</Link>
          <HelpLine compact title="Help:" />
        </footer>
        <Analytics />
      </body>
    </html>
  );
}
