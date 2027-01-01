import type { MetadataRoute } from "next";

export const dynamic = "force-static";

const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Smart Market",
    short_name: "Smart Market",
    description: "Ailənizin ortaq market siyahısı",
    start_url: basePath + "/",
    scope: basePath + "/",
    display: "standalone",
    background_color: "#f6f7f2",
    theme_color: "#f6f7f2",
    lang: "az",
    icons: [
      { src: basePath + "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }
    ]
  };
}
