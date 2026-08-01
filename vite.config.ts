import vinext from "vinext";
import { defineConfig } from "vite";
import { nitro } from "nitro/vite";
import { fileURLToPath } from "node:url";
import { sites } from "./build/sites-vite-plugin";

// macOS Seatbelt blocks FSEvents, so Codex previews need polling for HMR.
const isCodexSeatbeltSandbox = process.env.CODEX_SANDBOX === "seatbelt";

export default defineConfig(async () => {
  const isVercel = Boolean(
    process.env.VERCEL || process.env.NITRO_PRESET === "vercel",
  );

  // Keep Wrangler and Miniflare state project-local. These are non-secret tool
  // settings; application environment belongs in ignored `.env*` files.
  process.env.WRANGLER_WRITE_LOGS ??= "false";
  process.env.WRANGLER_LOG_PATH ??= ".wrangler/logs";
  process.env.MINIFLARE_REGISTRY_PATH ??= ".wrangler/registry";

  // Wrangler snapshots its log path while the Cloudflare plugin is imported.
  const platformPlugin = isVercel
    ? nitro({ preset: "vercel" })
    : (await import("@cloudflare/vite-plugin")).cloudflare({
        viteEnvironment: { name: "rsc", childEnvironments: ["ssr"] },
      });

  return {
    define: isVercel
      ? { "process.env.NEXT_PUBLIC_STORAGE_MODE": JSON.stringify("local") }
      : undefined,
    resolve: isVercel
      ? {
          alias: {
            "cloudflare:workers": fileURLToPath(
              new URL("./lib/vercel-cloudflare-stub.ts", import.meta.url),
            ),
          },
        }
      : undefined,
    server: isCodexSeatbeltSandbox
      ? { watch: { useFsEvents: false, usePolling: true } }
      : undefined,
    plugins: [
      vinext(),
      sites(),
      platformPlugin,
    ],
  };
});
