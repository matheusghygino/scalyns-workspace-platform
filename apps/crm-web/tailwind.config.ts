import scalynsPreset from "@scalyns/config-tailwind";
import type { Config } from "tailwindcss";

export default {
  darkMode: "class",
  presets: [scalynsPreset],
  content: ["./index.html", "./src/**/*.{ts,tsx}", "../../packages/ui/src/**/*.{ts,tsx}"],
} satisfies Config;
