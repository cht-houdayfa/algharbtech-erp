import type { Metadata, Viewport } from "next";
import { IBM_Plex_Sans_Arabic } from "next/font/google";
import { PwaSetup } from "@/components/pwa";
import { isLocale, localeMeta, locales } from "@/i18n/config";
import { getDictionaryFor } from "@/i18n/dictionaries";
import { notFound } from "next/navigation";
import "../globals.css";

const plex = IBM_Plex_Sans_Arabic({
  variable: "--font-plex-arabic",
  subsets: ["arabic", "latin"],
  weight: ["400", "500", "600", "700"],
});

export async function generateMetadata({ params }: LayoutProps<"/[lang]">): Promise<Metadata> {
  const { lang } = await params;
  const locale = isLocale(lang) ? lang : "ar";
  const t = (await getDictionaryFor(locale)).pwa;
  return {
    title: "Algharb ERP",
    description: "ERP for Moroccan businesses — Arabic, French, English",
    applicationName: t.shortName,
    manifest: `/${locale}/manifest.webmanifest`,
    icons: { icon: "/icons/icon-192.png", apple: "/icons/apple-touch-icon.png" },
    appleWebApp: { capable: true, title: t.shortName, statusBarStyle: "default" },
  };
}

export const viewport: Viewport = { themeColor: "#0f5a44", viewportFit: "cover" };

export async function generateStaticParams() {
  return locales.map((lang) => ({ lang }));
}

export default async function RootLayout({ children, params }: LayoutProps<"/[lang]">) {
  const { lang } = await params;
  if (!isLocale(lang)) notFound();
  const t = (await getDictionaryFor(lang)).pwa;
  return (
    <html lang={lang} dir={localeMeta[lang].dir} className={`${plex.variable} antialiased`}>
      <body className="font-sans">
        <PwaSetup offline={t.offline} />
        {children}
      </body>
    </html>
  );
}
