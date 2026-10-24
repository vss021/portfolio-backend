import { env } from "@/config/env";

/**
 * Email design tokens. Email clients ignore stylesheets and CSS variables, so
 * every component inlines these values.
 */
export const theme = {
  brand: env.MAIL_FROM_NAME,
  color: {
    primary: "#7c3aed",
    primaryText: "#ffffff",
    text: "#18181b",
    muted: "#71717a",
    border: "#e4e4e7",
    page: "#f4f4f5",
    card: "#ffffff",
    subtle: "#fafafa",
    infoBg: "#f5f3ff",
    infoBorder: "#ddd6fe",
    warnBg: "#fffbeb",
    warnBorder: "#fde68a",
  },
  font: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
  mono: "'SFMono-Regular', Menlo, Consolas, 'Liberation Mono', monospace",
  radius: "12px",
  width: 560,
} as const;
