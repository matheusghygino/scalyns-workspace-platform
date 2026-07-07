/* global module */

/** @type {import('tailwindcss').Config} */
const preset = {
  theme: {
    extend: {
      colors: {
        brand: {
          50: "#eef7ff",
          100: "#d9edff",
          500: "#2563eb",
          600: "#1d4ed8",
          900: "#172554",
        },
        surface: {
          canvas: "var(--scalyns-surface-canvas)",
          panel: "var(--scalyns-surface-panel)",
          border: "var(--scalyns-surface-border)",
        },
      },
      fontFamily: {
        sans: ["Inter", "ui-sans-serif", "system-ui", "sans-serif"],
      },
      borderRadius: {
        panel: "1rem",
      },
    },
  },
};

module.exports = preset;
