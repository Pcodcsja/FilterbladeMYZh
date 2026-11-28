"use strict";

const [translation, search] = chrome.runtime.getManifest().content_scripts;

async function restoreOpenTabs() {
  const tabs = await chrome.tabs.query({ url: translation.matches });
  const results = await Promise.allSettled(tabs.map(async tab => {
    if (tab.discarded || tab.id === undefined) return;
    const target = { tabId: tab.id };
    await chrome.scripting.insertCSS({ target, files: translation.css });
    await chrome.scripting.executeScript({ target, files: translation.js });
    await chrome.scripting.executeScript({ target, files: search.js, world: search.world });
  }));
  for (const result of results) {
    if (result.status === "rejected") console.debug("FilterBlade tab injection skipped", result.reason);
  }
}

chrome.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === "install" || reason === "update") {
    void restoreOpenTabs().catch(error => console.warn("FilterBlade tab recovery failed", error));
  }
});
