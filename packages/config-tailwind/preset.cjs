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
          DEFAULT: "var(--scalyns-brand)",
          hover: "var(--scalyns-brand-hover)",
          soft: "var(--scalyns-brand-soft)",
        },
        danger: {
          DEFAULT: "var(--scalyns-danger)",
          soft: "var(--scalyns-danger-soft)",
          foreground: "var(--scalyns-danger-foreground)",
          border: "var(--scalyns-danger-border)",
        },
        info: {
          DEFAULT: "var(--scalyns-info)",
          soft: "var(--scalyns-info-soft)",
          foreground: "var(--scalyns-info-foreground)",
          border: "var(--scalyns-info-border)",
        },
        surface: {
          canvas: "var(--scalyns-surface-canvas)",
          panel: "var(--scalyns-surface-panel)",
          "panel-muted": "var(--scalyns-surface-panel-muted)",
          border: "var(--scalyns-surface-border)",
          "border-strong": "var(--scalyns-surface-border-strong)",
        },
        success: {
          DEFAULT: "var(--scalyns-success)",
          soft: "var(--scalyns-success-soft)",
          foreground: "var(--scalyns-success-foreground)",
          border: "var(--scalyns-success-border)",
        },
        warning: {
          DEFAULT: "var(--scalyns-warning)",
          soft: "var(--scalyns-warning-soft)",
          foreground: "var(--scalyns-warning-foreground)",
          border: "var(--scalyns-warning-border)",
        },
        text: {
          primary: "var(--scalyns-text-primary)",
          muted: "var(--scalyns-text-muted)",
          subtle: "var(--scalyns-text-subtle)",
        },
        action: {
          DEFAULT: "var(--scalyns-action)",
          hover: "var(--scalyns-action-hover)",
        },
      },
      fontFamily: {
        sans: ["Inter", "ui-sans-serif", "system-ui", "sans-serif"],
      },
      borderColor: {
        DEFAULT: "var(--scalyns-surface-border)",
      },
      borderRadius: {
        sm: "var(--scalyns-radius-sm)",
        md: "var(--scalyns-radius-md)",
        lg: "var(--scalyns-radius-lg)",
        xl: "var(--scalyns-radius-xl)",
        panel: "var(--scalyns-radius-panel)",
      },
      boxShadow: {
        panel: "var(--scalyns-shadow-panel)",
        overlay: "var(--scalyns-shadow-overlay)",
        scalyns: "var(--scalyns-shadow-sm)",
      },
      outlineColor: {
        focus: "var(--scalyns-focus-ring)",
      },
    },
  },
};

module.exports = preset;
