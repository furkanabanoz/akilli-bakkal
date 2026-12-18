
import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import ServiceWorkerRegister from "@/components/service-worker-register";
import PersonalOfflineSync from "@/components/personal-offline-sync";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  applicationName: "Akıllı Bakkal",
  title: {
    default: "Akıllı Bakkal | Akıllı Market Yönetimi",
    template: "%s | Akıllı Bakkal",
  },
  description:
    "Satış, stok, müşteri, ürün ve kasa yönetimini tek bir platformda kolayca yönetin.",
  icons: {
    icon: [
      {
        url: "/icon.svg",
        type: "image/svg+xml",
      },
    ],
    shortcut: "/icon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="tr"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <head>
        <script id="theme-initialization" src="/theme-init.js" async />
      </head>
      <body className="min-h-full">
        <ServiceWorkerRegister />
        <PersonalOfflineSync />
        {children}
      </body>
    </html>
  );
}
