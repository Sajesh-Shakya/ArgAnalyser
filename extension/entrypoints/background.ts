import { defineBackground } from "wxt/utils/define-background";
import { browser } from "wxt/browser";

export default defineBackground(() => {
  if (import.meta.env.FIREFOX) {
    // Firefox has a sidebar in place of Chrome's side panel.
    const firefox = browser as unknown as {
      browserAction: typeof browser.action;
      sidebarAction: { toggle: () => Promise<void> };
    };
    firefox.browserAction.onClicked.addListener(() => firefox.sidebarAction.toggle());
  } else {
    browser.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  }
});
