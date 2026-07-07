import { preprocessMeltUI, sequence } from "@melt-ui/pp";
import adapter from "@sveltejs/adapter-cloudflare";
/** @type {import('@sveltejs/kit').Config}*/
const config = {
  preprocess: sequence([preprocessMeltUI()]),
  kit: {
    // Deploys to Cloudflare Pages / Workers. See https://svelte.dev/docs/kit/adapter-cloudflare
    adapter: adapter(),
  },
  vitePlugin: {
    dynamicCompileOptions: ({ filename }) =>
      filename.includes("node_modules")
        ? undefined
        : {
            runes: true,
          },
  },
};
export default config;
