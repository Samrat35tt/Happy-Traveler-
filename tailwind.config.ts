import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      spacing: {
        "4.5": "1.125rem",
      },
      fontFamily: {
        sans: ["'DM Sans'", "sans-serif"],
      },
      colors: {
        ht: {
          bg: "#ECF1F9",
          hover: "#F5F3EF",
          font: "#4B5F9B",
        },
        surface: {
          cool: "#ECF1F9",
          warm: "#ECF1F9",
          hover: "#F5F3EF",
        },
        brand: {
          green: "#0e7d4d",
          darkGreen: "#095333",
          lightGreen: "#edf8f0",
          cardHover: "#F5F3EF",
          yellow: "#f5a623",
          sidebar: "#ECF1F9",
          canvas: "#ECF1F9",
          border: "#d5dfec",
          text: "#4B5F9B",
          muted: "#6b7ea8"
        }
      }
    },
  },
  plugins: [],
};
export default config;
