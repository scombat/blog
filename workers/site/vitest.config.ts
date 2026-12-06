import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

// Tests run in workerd with the real wrangler.jsonc, but against small
// fixture assets instead of the site build.
export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
      miniflare: {
        assets: {
          directory: "./test/fixtures/assets",
          binding: "ASSETS",
          routerConfig: { invoke_user_worker_ahead_of_assets: true },
          assetConfig: {
            html_handling: "auto-trailing-slash",
            not_found_handling: "404-page",
          },
        },
      },
    }),
  ],
});
