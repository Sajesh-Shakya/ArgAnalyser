import { defineConfig } from "wxt";
import { key } from "./extension-id.json";

export default defineConfig({
  modules: ["@wxt-dev/module-react"],
  manifest: {
    name: "Thread argument analyzer",
    description: "See how the debate in a discussion thread stands, and contest it.",
    key,
    action: {},
    host_permissions: [
      "https://news.ycombinator.com/*",
      "https://hn.algolia.com/*",
      "http://127.0.0.1:8765/*",
    ],
    permissions: ["scripting"],
  },
});
