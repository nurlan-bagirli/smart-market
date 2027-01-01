import type { Metadata, Viewport } from "next";
import "./globals.css";
import { PwaRegister } from "./pwa-register";

const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";

export const metadata: Metadata = {
  title: "Smart Market — Ailə alış-verişi",
  description: "Ailənizin ağıllı və ortaq market siyahısı.",
  applicationName: "Smart Market",
  icons: { icon: basePath + "/icon.svg", apple: basePath + "/icon.svg" },
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Smart Market",
  },
  manifest: basePath + "/manifest.webmanifest",
};

export const viewport: Viewport = {
  themeColor: "#f6f7f2",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="az">
      <body><PwaRegister />{children}</body>
    </html>
  );
}
