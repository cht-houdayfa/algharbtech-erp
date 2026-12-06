import type { Metadata } from "next";
import { IBM_Plex_Sans_Arabic } from "next/font/google";
import { isLocale, localeMeta, locales } from "@/i18n/config";
import { notFound } from "next/navigation";
import "../globals.css";

const plex = IBM_Plex_Sans_Arabic({
  variable: "--font-plex-arabic",
  subsets: ["arabic", "latin"],
  weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
  title: "Algharb ERP",
  description: "ERP for Moroccan businesses — Arabic, French, English",
};

export async function generateStaticParams() {
  return locales.map((lang) => ({ lang }));
}

export default async function RootLayout({ children, params }: LayoutProps<"/[lang]">) {
  const { lang } = await params;
  if (!isLocale(lang)) notFound();
  return (
    <html lang={lang} dir={localeMeta[lang].dir} className={`${plex.variable} antialiased`}>
      <body className="font-sans">{children}</body>
    </html>
  );
}
