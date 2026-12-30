import { defineConfig } from "wxt";
import { geckoId, key } from "./extension-id.json";

export default defineConfig({
  modules: ["@wxt-dev/module-react"],
  // Readable Firefox builds: Mozilla asks for the source of anything minified.
  vite: (env) => (env.browser === "firefox" ? { build: { minify: false } } : {}),
  manifest: ({ browser }) => {
    const sites = ["https://news.ycombinator.com/*", "https://hn.algolia.com/*"];
    const common = {
      name: "Thread argument analyzer",
      description: "See how the debate in a discussion thread stands, and contest it.",
      action: {},
    };
    if (browser === "firefox") {
      // Manifest V2: hosts are permissions, and Firefox's match patterns cannot name a port.
      return {
        ...common,
        permissions: ["scripting", "storage", ...sites, "http://127.0.0.1/*"],
        browser_specific_settings: {
          gecko: {
            id: geckoId,
            strict_min_version: "140.0",
            // The thread's comments are sent to the local server, which sends them to the model.
            data_collection_permissions: { required: ["websiteContent"] },
          },
        },
      };
    }
    return {
      ...common,
      key,
      host_permissions: [...sites, "http://127.0.0.1:8765/*"],
      permissions: ["scripting", "storage"],
    };
  },
});
