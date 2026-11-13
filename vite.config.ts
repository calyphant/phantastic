import tailwindcss from "@tailwindcss/vite";
import adapter from "@sveltejs/adapter-cloudflare";
import { sveltekit } from "@sveltejs/kit/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [
    tailwindcss(),
    sveltekit({
      // Deploys to Cloudflare Pages / Workers. See https://svelte.dev/docs/kit/adapter-cloudflare
      adapter: adapter(),
      compilerOptions: {
        // Runes mode for the project, not for libraries (which may still ship legacy components).
        runes: ({ filename }) => (filename.split(/[/\\]/).includes("node_modules") ? undefined : true),
      },
    }),
  ],
  optimizeDeps: {
    exclude: ["elkjs"],
  },
  ssr: {
    noExternal: ["elkjs"],
  },
});