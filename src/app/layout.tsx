import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Smart Market — Ailə alış-verişi",
  description: "Ailənizin ağıllı və ortaq market siyahısı.",
  applicationName: "Smart Market",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Smart Market",
  },
  manifest: "/manifest.webmanifest",
};

export const viewport: Viewport = {
  themeColor: "#f6f7f2",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="az">
      <body>{children}</body>
    </html>
  );
}
