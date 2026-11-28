"use strict";

const preferences = globalThis.FilterBladeZhPreferences;
const languageSelect = document.querySelector("#language");
const fontSelect = document.querySelector("#font");
const selects = [languageSelect, fontSelect];
const status = document.querySelector("#status");
const copy = {
  "zh-CN": ["显示语言", "显示字体", "跟随语言", "打开", "无法读取或保存设置。请重新打开扩展弹窗。"],
  "zh-TW": ["顯示語言", "顯示字體", "跟隨語言", "開啟", "無法讀取或儲存設定。請重新開啟擴充功能視窗。"],
  en: ["Display language", "Display font", "Match language", "Open", "Could not read or save settings. Reopen the extension popup."],
};
let saved = {};

function render() {
  const language = preferences.language(saved);
  const font = preferences.font(saved);
  const [languageLabel, fontLabel, systemFont, open] = copy[language];
  const root = document.documentElement;
  root.lang = language;
  if (font === "system") delete root.dataset.filterbladeZhFont;
  else root.dataset.filterbladeZhFont = font;
  languageSelect.value = language;
  fontSelect.value = font;
  document.querySelector("#language-label").textContent = languageLabel;
  document.querySelector("#font-label").textContent = fontLabel;
  fontSelect.options[0].textContent = systemFont;
  for (const link of document.querySelectorAll(".game-links a")) {
    link.textContent = `${open} ${link.dataset.game}`;
  }
}

function showError() {
  status.textContent = copy[preferences.language(saved)][4];
  status.hidden = false;
}

async function save(key, value) {
  selects.forEach(select => { select.disabled = true; });
  status.hidden = true;
  try {
    await chrome.storage.local.set({ [key]: value });
    saved[key] = value;
  } catch {
    showError();
  } finally {
    render();
    selects.forEach(select => { select.disabled = false; });
  }
}

languageSelect.addEventListener("change", () => save(preferences.key, languageSelect.value));
fontSelect.addEventListener("change", () => save(preferences.fontKey, fontSelect.value));

chrome.storage.local.get(preferences.keys).then(settings => {
  saved = settings;
  render();
  selects.forEach(select => { select.disabled = false; });
}).catch(showError);
