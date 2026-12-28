import { defineConfig } from "wxt";
import { geckoId, key } from "./extension-id.json";

export default defineConfig({
  modules: ["@wxt-dev/module-react"],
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
        permissions: ["scripting", ...sites, "http://127.0.0.1/*"],
        browser_specific_settings: { gecko: { id: geckoId } },
      };
    }
    return {
      ...common,
      key,
      host_permissions: [...sites, "http://127.0.0.1:8765/*"],
      permissions: ["scripting"],
    };
  },
});
