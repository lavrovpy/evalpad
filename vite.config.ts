import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { configDefaults } from "vitest/config";

import { APP_NAME, APP_TAGLINE } from "./src/brand.ts";

// index.html cannot import a module, so the name and tagline are written into it here.
const brandHtml = (): Plugin => ({
  name: "brand-html",
  transformIndexHtml: (html) =>
    html.replaceAll("%APP_NAME%", APP_NAME).replaceAll("%APP_TAGLINE%", APP_TAGLINE),
});

/**
 * A Content-Security-Policy for the built page: only its own scripts run, so an injected
 * script cannot read the key in localStorage. connect-src stays open because an
 * OpenAI-compatible base URL can be any host, a local one included. Build only: the dev
 * server injects inline scripts of its own.
 */
const contentSecurityPolicy = (): Plugin => ({
  name: "content-security-policy",
  apply: "build",
  transformIndexHtml: {
    order: "post",
    handler: (html) => {
      // Every inline script, attributes or not; one with a src is covered by 'self'.
      const inline = [...html.matchAll(/<script(?![^>]*(?<![\w-])src\s*=)[^>]*>([\s\S]*?)<\/script>/g)].map(
        ([, body = ""]) => `'sha256-${createHash("sha256").update(body).digest("base64")}'`,
      );
      const policy = [
        "default-src 'self'",
        `script-src 'self' ${inline.join(" ")}`.trim(),
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data:",
        "font-src 'self'",
        "connect-src *",
        "object-src 'none'",
        "base-uri 'none'",
        "form-action 'none'",
      ].join("; ");
      const charset = '<meta charset="utf-8" />';
      // Fail the build rather than ship a page without its policy after an edit to index.html.
      if (!html.includes(charset)) throw new Error(`index.html has no ${charset} to place the CSP after.`);
      return html.replace(charset, `${charset}\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`);
    },
  },
});

export default defineConfig({
  // GitHub Pages serves the site under /<repository>/; the deploy workflow sets BASE_PATH.
  base: process.env.BASE_PATH ?? "/",
  plugins: [react(), tailwindcss(), brandHtml(), contentSecurityPolicy()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "tests/**/*.test.ts"],
    exclude: [...configDefaults.exclude, "tests/live/**", "e2e/**"],
  },
});
