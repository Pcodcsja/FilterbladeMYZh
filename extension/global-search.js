(() => {
  "use strict";

  const prototype = globalThis.GlobalUserSearch?.prototype;
  if (!prototype?.findAllWith || !prototype.doSearch || !prototype.openSuggestions || !prototype.onKeyInput) return;

  const cleanupKey = Symbol.for("filterblade-zh.search-cleanup");
  prototype[cleanupKey]?.();
  const lifetime = new AbortController();
  const eventOptions = { signal: lifetime.signal };
  const nativeSearch = prototype.doSearch;
  const nativeSuggestions = prototype.openSuggestions;
  const nativeKeyInput = prototype.onKeyInput;
  const findRules = prototype.findAllWith;
  const queryEvent = "filterblade-zh:search-query";
  const resultEvent = "filterblade-zh:search-aliases";
  const searchSelector = "#globalSearchInput, #mobileGlobalSearchInput";
  const searches = new WeakMap();
  const composing = new WeakSet();
  const composingKeys = new WeakSet();
  const hanText = /\p{Script=Han}/u;

  function isPoe1() {
    return globalThis.gFilterBlade?.getGameType?.() === "Poe1";
  }

  function aliasesFor(query) {
    let aliases = [];
    const receive = event => {
      if (typeof event.detail !== "string") return;
      try {
        const result = JSON.parse(event.detail);
        if (Array.isArray(result)) {
          aliases = result.slice(0, 10).filter(alias =>
            typeof alias?.name === "string" && typeof alias.label === "string");
        }
      } catch {
        // Only the localized search should be affected by an unavailable dictionary.
      }
    };
    document.addEventListener(resultEvent, receive);
    try {
      document.dispatchEvent(new CustomEvent(queryEvent, { detail: query }));
    } finally {
      document.removeEventListener(resultEvent, receive);
    }
    return aliases;
  }

  function safeDisplayLabel(text) {
    const span = document.createElement("span");
    span.textContent = text;
    return span.innerHTML;
  }

  async function searchChinese(search, query, container, reopen = false) {
    const previous = searches.get(search);
    if (!reopen && previous?.query === query && previous.container === container && previous.results.isConnected) return;

    const results = document.createElement("div");
    results.style.textAlign = "center";
    if (container) container.replaceChildren(results);
    else search.createResultDisplayContainer().append(results);
    search.firstResultButton = null;

    const request = { query, container, results };
    searches.set(search, request);
    const aliases = aliasesFor(query);
    const grouped = await Promise.all(aliases.map(async alias => {
      try {
        return await findRules.call(search, alias.name, 5);
      } catch {
        return [];
      }
    }));
    if (lifetime.signal.aborted || searches.get(search) !== request || !results.isConnected || !isPoe1()) return;

    const matches = [];
    for (const [index, group] of grouped.entries()) {
      const { name, label } = aliases[index];
      for (const rule of group) {
        if (!rule.entry || search.isEntryInResults(matches, rule)) continue;
        const title = search.getEntryDisplayName(rule.entry);
        matches.push({
          ...rule,
          displayName: safeDisplayLabel(title && title !== name ? `${label} · ${title}` : label),
          jumpHint: rule.jumpHint || name,
        });
        if (matches.length === search.maxResultCount) break;
      }
      if (matches.length === search.maxResultCount) break;
    }
    if (matches.length) {
      search.generateHtmlForResultList(matches, null, results);
    } else {
      const empty = document.createElement("h3");
      empty.textContent = "No matching filter rules.";
      results.append(empty);
    }
  }

  prototype.doSearch = function (query, container) {
    if (isPoe1() && hanText.test(query)) return searchChinese(this, query.trim(), container);
    searches.delete(this);
    return nativeSearch.apply(this, arguments);
  };

  prototype.openSuggestions = function (container, input) {
    if (isPoe1() && hanText.test(input?.value)) return searchChinese(this, input.value.trim(), container, true);
    return nativeSuggestions.apply(this, arguments);
  };

  prototype.onKeyInput = function (event, container) {
    if (isPoe1() && event?.target?.matches(searchSelector)) {
      const input = event.target;
      if (event.isComposing || event.keyCode === 229 || composing.has(input) || composingKeys.delete(input)) return;
      if (hanText.test(input.value)) {
        if (event.key === "Enter" || event.keyCode === 13) return this.selectFirstResult(container);
        if (event.key === "Control" || event.key === "Shift") return;
        return this.doSearch(input.value, container);
      }
    }
    return nativeKeyInput.apply(this, arguments);
  };

  document.addEventListener("compositionstart", event => {
    if (event.target.matches?.(searchSelector)) composing.add(event.target);
  }, eventOptions);

  function updateFromInput(event) {
    const input = event.target;
    if (!input.matches?.(searchSelector) || !isPoe1() || event.isComposing || composing.has(input)) return;
    const search = globalThis.gFilterBlade?.loggedGlobals?.globalUserSearch;
    if (!search) return;
    if (hanText.test(input.value)) {
      const mobileResults = input.id === "mobileGlobalSearchInput" ? input.nextElementSibling : undefined;
      void search.doSearch(input.value, mobileResults);
    } else if (searches.delete(search)) {
      search.firstResultButton = null;
    }
  }

  document.addEventListener("compositionend", event => {
    composing.delete(event.target);
    updateFromInput(event);
  }, eventOptions);
  document.addEventListener("input", updateFromInput, eventOptions);
  document.addEventListener("paste", updateFromInput, eventOptions);
  document.addEventListener("keydown", event => {
    const input = event.target;
    if (!input.matches?.(searchSelector)) return;
    if (event.isComposing || event.keyCode === 229 || composing.has(input)) composingKeys.add(input);
    else composingKeys.delete(input);
  }, { ...eventOptions, capture: true });

  prototype[cleanupKey] = () => {
    lifetime.abort();
    prototype.doSearch = nativeSearch;
    prototype.openSuggestions = nativeSuggestions;
    prototype.onKeyInput = nativeKeyInput;
  };
})();
