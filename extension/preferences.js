(() => {
  "use strict";

  const key = "filterBladeZhLanguage";
  const fontKey = "filterBladeZhFont";
  const legacyKey = "filterBladeZhEnabled";
  const languages = ["zh-CN", "zh-TW", "en"];
  const fonts = ["system", "pico", "misans"];

  globalThis.FilterBladeZhPreferences = Object.freeze({
    key,
    fontKey,
    keys: [key, fontKey, legacyKey],
    language(settings) {
      if (languages.includes(settings[key])) return settings[key];
      return settings[legacyKey] === false ? "en" : "zh-CN";
    },
    font(settings) {
      return fonts.includes(settings[fontKey]) ? settings[fontKey] : "system";
    },
  });
})();
