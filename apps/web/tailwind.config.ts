import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        "sy-cream": "#FFF6E5",
        "sy-saffron": "#FF9F1C",
        "sy-teal": "#0FA3B1",
        "sy-mango": "#FFD23F",
        "sy-hibiscus": "#EF476F",
        "sy-sky": "#6EC6FF",
        "sy-ink": "#1D2B53",
      },
      fontFamily: {
        display: ["var(--font-baloo)", "system-ui", "sans-serif"],
        sans: ["var(--font-nunito)", "system-ui", "sans-serif"],
      },
      boxShadow: {
        ticket: "4px 4px 0px #1D2B53",
        "ticket-lg": "6px 6px 0px #1D2B53",
        btn: "3px 3px 0px #1D2B53",
        "btn-pressed": "1px 1px 0px #1D2B53",
      },
    },
  },
  plugins: [],
};

export default config;
