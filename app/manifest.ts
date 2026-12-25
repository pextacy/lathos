import type { MetadataRoute } from "next";
export const dynamic = "force-static";
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Lathos", short_name: "Lathos", description: "Can I still get home tonight?", start_url: "/", display: "standalone",
    background_color: "#0c1830", theme_color: "#0c1830", icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
  };
}
