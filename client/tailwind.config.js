export default {
  darkMode: ["selector", '[data-theme="dark"]'],
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        display: ["Erode", "Georgia", "serif"],
        sans: ["Sentient", "system-ui", "-apple-system", "sans-serif"],
        mono: ["JetBrains Mono", "ui-monospace", "SFMono-Regular", "monospace"],
      },
      colors: {
        canvas: "var(--nx-canvas)",
        surface: "var(--nx-surface)",
        sand: "var(--nx-surface-subtle)",
        ink: "var(--nx-ink)",
        muted: "var(--nx-ink-muted)",
        anchor: "var(--nx-anchor)",
        accent: "var(--nx-accent)",
        "accent-hover": "var(--nx-accent-hover)",
        sos: "var(--nx-sos)",
        teal: { 700: "var(--nx-accent)" },
        sky: { 700: "var(--nx-info)" },
      },
      borderRadius: {
        card: "var(--nx-radius-card)",
        control: "var(--nx-radius-control)",
      },
    },
  },
  plugins: [],
};
