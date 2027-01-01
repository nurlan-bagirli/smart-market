"use client";
import { useEffect } from "react";

export function PwaRegister() {
  useEffect(() => {
    if ("serviceWorker" in navigator) {
      const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";
      void navigator.serviceWorker.register(basePath + "/sw.js").catch((error) =>
        console.error("Service worker registration failed:", error)
      );
    }
  }, []);
  return null;
}
