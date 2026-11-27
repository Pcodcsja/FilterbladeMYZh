(() => {
  "use strict";

  const ui = globalThis.FilterBladeZhUi;
  const prose = globalThis.FilterBladeZhProse;
  const overview = globalThis.FilterBladeZhOverview;
  const ruleLabels = globalThis.FilterBladeZhRuleLabels;
  const terms = globalThis.FilterBladeZhTerms;
  const effects = globalThis.FilterBladeZhEffects;
  const traditional = globalThis.FilterBladeZhTraditional;
  const preferences = globalThis.FilterBladeZhPreferences;
  const taiwanPhrases = {
    "异界图鉴": "輿圖", "丝线": "綢帶", "黑影巫会": "巫影密會", "内脏": "臟器",
    "雾魇宝珠": "譫妄玉", "禁域典籍": "禁忌之書", "呢喃精华": "呢喃精髓", "赏金猎人印记": "盜賊之印",
    "小于": "小於", "大于": "大於", "等于": "等於", "范围": "範圍",
    "粘贴": "貼上", "创建": "建立", "隐匿": "隱匿",
    "用于": "用於", "示例": "範例", "雷霆圣杖": "雷霆聖杖", "巅峰": "巔峰",
    "雾隐物品": "壟罩物品", "达克特": "杜卡特",
    "费西亚的遗产": "費西亞的遺產", "雕像": "魔偶", "奇术之尘": "奇術魔塵",
    "贤主之邀": "釋界之邀", "异界图鉴虚空石": "輿圖虛空石", "赏金目标": "劫盜目標",
    "改造技能宝石": "變異技能寶石", "试炼": "試煉",
    "魔物园": "獸園", "蓝晶矿坑": "碧藍礦坑", "制作区域": "製作區域", "已鉴定": "已鑑定", "防御": "防禦",
    "酊剂": "萃取物", "召唤生物": "召喚物", "法术伤害压制": "法術壓抑", "项链": "項鍊",
    "腐化固定词缀": "汙染固定詞綴", "腐化箭袋": "汙染箭袋", "腐化手套": "汙染手套",
    "庄园命能": "豐收生靈之力", "命能": "生靈之力",
    "菌潮肆虐地图": "凋落蔓延地圖", "菌潮地图": "凋落的地圖", "腐化词缀": "汙染詞綴", "已腐化": "已汙染",
    "回忆束丝": "記憶絲縷", "圣战者": "聖戰士", "裂界者": "異界尊師", "督军势力": "總督軍勢力", "猎人势力": "狩獵者勢力",
    "夺宝奇兵": "劫盜", "夺宝": "劫盜", "猎魔": "獸獵", "幻境": "蜃景", "古藏密钥": "遺鑰",
    "焚界者": "灼烙總督", "灭界者": "吞噬天地", "背叛隐匿词缀": "反叛隱匿詞綴",
    "杜卡特金币": "達克特", "雾隐": "壟罩", "永恒迷宫": "永恆迷宮",
    "孕育赠礼": "胎贈", "改造宝石": "變異寶石", "未腐化": "未汙染", "其余": "其餘",
    "设置": "設定", "自定义": "自訂", "网络": "網路",
    "链接": "連結", "账号": "帳號", "保存": "儲存", "加载": "載入",
    "导入": "匯入", "导出": "匯出", "查看": "檢視", "视频": "影片",
  };
  const taiwanPattern = new RegExp(`${Object.keys(taiwanPhrases).join("|")}|[\\u3400-\\u9fff]`, "g");
  const effectContent = Symbol("effect text");
  const effectLabel = "label.VisualUtilityItemHoverBoxLabel[style*='pre-line']";
  const attributes = ["title", "aria-label", "placeholder"];
  const baseInput = ".VC_SortableListTextInput";
  const baseSuggestion = ".SortableList_SuggestionContainer > datalist > option";
  const attributeSelector = attributes.map(name => `[${name}]`).join(",");
  const blocked = [
    "script", "style", "template", "noscript", "svg", "canvas", "textarea", "pre", "code",
    "[contenteditable]", "[role=textbox]", ".CodeMirror", ".monaco-editor", ".ace_editor",
    ".VisualUtilityItemHoverFilterEntryDiv", "#ScreenTitle_GlobalCurrentFilterName",
    "[id^=profileSaveStateName]", "[data-presetid] > label:nth-of-type(-n+2)",
  ].join(",");
  const itemContext = [
    ".VisualUtilityItemLabel", ".VisualUtilityItemHoverBoxStatValueLabel", ".TierListContainer",
    ".VisualUtilityItemHoverDiv > div:first-child > .VisualUtilityItemHoverBoxLabel",
    ".VisualControlSortableList [data-sortlistelevalue] > div > label",
  ].join(",");
  const appearanceWords = {
    Large: "大型", Medium: "中型", Small: "小型", Red: "红色", Green: "绿色", Blue: "蓝色",
    Brown: "棕色", White: "白色", Yellow: "黄色", Cyan: "青色", Grey: "灰色", Orange: "橙色",
    Pink: "粉色", Purple: "紫色", Circle: "圆形", Diamond: "菱形", Hexagon: "六边形",
    Square: "方形", Star: "星形", Triangle: "三角形", Cross: "十字", Moon: "月牙",
    Raindrop: "水滴", Kite: "风筝形", Pentagon: "五边形", UpsideDownHouse: "倒置房屋", Temp: "短暂",
  };
  const currencyTiers = { God: "顶级", High: "高级", Mid: "中级", Basic: "基础" };
  const stackGroups = {
    "higher supplies": "较高优先级补给",
    "lower supplies": "较低优先级补给",
    "portal scrolls": "传送卷轴",
    "wisdom scrolls": "知识卷轴",
  };
  const customRuleLabels = new Map(Object.entries(ruleLabels).map(([name, label]) => [name.toLowerCase(), label]));
  const gemQualifiers = {
    "(any)": "（不限种类）",
    "(all others)": "（其余宝石）",
    "not corrupted": "，未腐化",
    "selected vaal only": "，仅限指定瓦尔宝石",
  };
  const operatorLabels = {
    "< lower than": "< 小于",
    "> higher than": "> 大于",
    "<= at most": "<= 至多",
    ">= at least": ">= 至少",
    any: "不限",
    "= equal to": "= 等于",
    range: "范围",
  };
  const strictnessInfo = {
    "Reduced highlight on": level => `${level}档降低高亮程度`,
    "Hidden starting with": level => `从${level}档起隐藏`,
    "Hides items starting with": level => `从${level}档起隐藏物品`,
    "Disabled starting with": level => `从${level}档起停用`,
  };
  const itemPrefixes = /^(Superior|Shaped|Elder|Blighted|Fated|Blight-Ravaged|Synthesised) /;
  const elapsedUnits = { day: "天", hour: "小时", minute: "分钟", second: "秒" };
  const classLabels = {
    "1H Melee": "单手近战武器", "2H Melee": "双手近战武器",
    "Caster And Ranged Weapon": "施法与远程武器", Armour: "护甲", Jewellery: "饰品",
    "All Gear": "所有装备", "All Gear Classes Plus Jewel": "所有装备类别及珠宝",
    "Cursed Ducat": "受诅咒的达克特", "Misc Map Items": "其他地图物品",
    "Enshrouded Items": "雾隐物品", Chart: "海图", Viscera: "内脏",
    "Hybrid Flasks": "复合药剂", "Sanctified Relics": "圣洁遗物", Charms: "咒符", Idols: "雕像",
    ES: "能量护盾", Evasion: "闪避",
  };
  const savedModes = { SC: "Softcore", HC: "Hardcore", SSF: "Solo Self-Found", Ruthless: "Ruthless" };
  const savedStrictness = /^(Uber Plus Strict|Uber\+1 Strict|Very Strict|Uber Strict|Mega Strict|Giga Strict|Apex Strict|Semi-Strict|Semi Strict|Regular|Strict|Soft)(?: (.+))?$/;
  const months = "January February March April May June July August September October November December".split(" ");
  const originals = new Map();
  const composingBaseKeys = new WeakSet();
  const pending = new Set();
  const observer = new MutationObserver(onMutations);
  let language = "zh-CN";
  let font = "system";
  let active = null;
  let scheduled = false;
  let needsPrune = false;

  function isPoe1() {
    const query = new URLSearchParams(location.search);
    const game = query.get("game");
    if (game) return game === "Poe1";
    // FilterBlade uses the last game on links without the game parameter.
    const selected = document.getElementById("gameTypeSelector")?.value;
    if (selected) return selected === "Poe1";
    try {
      return localStorage.getItem("lastGameType") === "Poe1";
    } catch {
      return false;
    }
  }

  function localize(text, locale = active) {
    if (locale !== "zh-TW") return text;
    return text.replace(taiwanPattern, part => taiwanPhrases[part] ?? traditional.characters[part] ?? part);
  }

  function itemTerm(key, locale = active) {
    const map = /^Map \(Tier (\d+)\)$/.exec(key);
    if (map) return localize(`地图（${map[1]} 阶）`, locale);
    if (locale === "zh-TW" && Object.hasOwn(traditional.terms, key)) return traditional.terms[key];
    return Object.hasOwn(terms, key) ? localize(terms[key], locale) : undefined;
  }

  const searchQueryEvent = "filterblade-zh:search-query";
  const searchResultEvent = "filterblade-zh:search-aliases";
  const hanText = /\p{Script=Han}/u;
  let searchAliases;

  function normalizeSearchText(text) {
    return text.trim().toLowerCase().replace(/\p{Script=Han}/gu, character =>
      character === "圣" ? "聖" : traditional.characters[character] ?? character);
  }

  function getSearchAliases() {
    if (searchAliases) return searchAliases;
    const keys = new Set([...Object.keys(terms), ...Object.keys(traditional.terms)]);
    const locales = ["zh-CN", "zh-TW"];
    const index = [];
    const add = (name, labels) => {
      const aliases = labels.map(label => label && hanText.test(label) ? normalizeSearchText(label) : undefined);
      if (aliases.some(Boolean)) index.push({ name, labels, aliases });
    };
    for (const name of keys) add(name, locales.map(locale => itemTerm(name, locale)));
    for (const [name, translation] of Object.entries({ ...ui, ...ruleLabels })) {
      if (keys.has(name) || name.length > 65 || translation.length > 45) continue;
      add(name.replace(/:$/, ""), locales.map(locale =>
        localize(translation, locale).replace(/\{([^{}]+)\}/g, (_, key) => itemTerm(key, locale) ?? key)));
    }
    searchAliases = index;
    return index;
  }

  function onSearchQuery(event) {
    if (!isPoe1() || typeof event.detail !== "string" || event.detail.length > 100 || !hanText.test(event.detail)) return;
    const query = normalizeSearchText(event.detail);
    const primary = language === "zh-TW" ? 1 : 0;
    const matches = new Map();
    for (const entry of getSearchAliases()) {
      for (const alias of entry.aliases) {
        const position = alias?.indexOf(query) ?? -1;
        if (position < 0) continue;
        const quality = alias === query ? 0 : position === 0 ? 1 : 2;
        const rank = quality * 1000 + alias.length;
        if (matches.has(entry.name) && matches.get(entry.name).rank <= rank) continue;
        matches.set(entry.name, { name: entry.name, label: entry.labels[primary] ?? alias, rank });
      }
    }
    const ranked = [...matches.values()].sort((left, right) => left.rank - right.rank);
    const exact = ranked[0]?.rank < 1000;
    const result = (exact ? ranked.filter(match => match.rank < 1000) : ranked).slice(0, 10);
    document.dispatchEvent(new CustomEvent(searchResultEvent, { detail: JSON.stringify(result) }));
  }

  function customizerPreviewName(key) {
    if (key === "Gambler") return itemTerm("The Gambler");
    if (key === "Maven's") return localize("贤主之邀");
  }

  function classLabel(key) {
    if (key === "Misc Map Items") return localize(classLabels[key]);
    return itemTerm(key) ?? (Object.hasOwn(classLabels, key) ? localize(classLabels[key]) : undefined);
  }

  function translateClassControl(key, scope) {
    if (scope.closest("button[id^=CheckBoxButtonCompactBtn]")) {
      const labels = key.split(", ");
      const translated = labels.map(classLabel);
      if (translated.some(Boolean)) return translated.map((label, index) => label ?? labels[index]).join("、");
    }
    if (scope.closest(".CheckBoxButtons")) {
      if (key.endsWith(":")) {
        const label = classLabel(key.slice(0, -1));
        return label && label + "：";
      }
      return classLabel(key);
    }
  }

  function isBaseInput(input) {
    return input?.matches(baseInput) && (input.placeholder === "Enter BaseType" ||
      originals.get(input)?.get("placeholder")?.source === "Enter BaseType");
  }

  function baseNames(value) {
    const other = active === "zh-TW" ? "zh-CN" : "zh-TW";
    return [...new Set([itemTerm(value), itemTerm(value, other)].filter(Boolean))];
  }

  function onBaseSubmit(event) {
    if (!active || !isPoe1() || !(event.target instanceof Element)) return;
    const keyboard = event.type === "keyup";
    const input = keyboard
      ? event.target
      : event.target.closest(".VC_SortableListAddButton")
        ?.closest(".VisualControlSortableListAddItemContainer")?.querySelector(baseInput);
    if (!isBaseInput(input) || !input.list) return;
    if (keyboard) {
      const wasComposing = composingBaseKeys.delete(input);
      if (event.key !== "Enter") return;
      // FilterBlade submits on keyup. The first Enter may just confirm IME input.
      if (event.isComposing || wasComposing) {
        event.stopPropagation();
        return;
      }
    }
    const options = [...input.list.options].filter(option => !option.disabled);
    const values = input.value.split(";").map(part => {
      const name = part.trim();
      const english = options.find(option => option.value.toLowerCase() === name.toLowerCase());
      if (english) return english.value;
      if (!/\p{Script=Han}/u.test(name)) return name;
      const matches = new Set(options.filter(option => baseNames(option.value).includes(name)).map(option => option.value));
      return matches.size === 1 ? matches.values().next().value : name;
    });
    if (values.some(value => /\p{Script=Han}/u.test(value))) {
      event.preventDefault();
      event.stopPropagation();
      input.setCustomValidity(localize("请从候选列表中选择对应的基底。"));
      input.reportValidity();
      input.setCustomValidity("");
      return;
    }
    input.value = values.join(";");
  }

  function replaceText(value, translation) {
    return translation ? value.replace(/\S[\s\S]*\S|\S/, () => translation) : value;
  }

  function translateRuleTitle(key) {
    const exactLabel = customRuleLabels.get(key.toLowerCase());
    if (exactLabel) return exactLabel;
    key = key.replace(/:$/, "");
    const label = customRuleLabels.get(key.toLowerCase());
    if (label) return label;
    const idol = /^(Minor|Kamasan|Totemic|Noble|Burial|Conqueror) Idols \((\d+)x(\d+)\) - (Rare|Magic)$/i.exec(key);
    if (idol) {
      const [, family, width, height, rarity] = idol;
      const name = family[0].toUpperCase() + family.slice(1).toLowerCase();
      return `${rarity.toLowerCase() === "rare" ? "稀有" : "魔法"}{${name} Idol}（${width}×${height}）`;
    }
    const dust = /^(\d+)\+ Dust\/Slot Uniques$/i.exec(key);
    if (dust) return `传奇物品（每格至少 ${dust[1]} 奇术之尘）`;
    const stack = /^(Higher Supplies|Lower Supplies|Portal Scrolls|Wisdom Scrolls): (\d+)\+ Stack$/i.exec(key);
    if (stack) return `${stackGroups[stack[1].toLowerCase()]}：至少 ${stack[2]} 个`;
    const reward = /^([A-GS](?:\+[A-GS])*) Tier \(Currency Rewards\)$/i.exec(key);
    if (reward) return `${reward[1]} 档（通货奖励）`;
    const lifeforce = /^Lifeforce Stacksize: ([SABCDE])$/i.exec(key);
    if (lifeforce) return `命能堆叠：${lifeforce[1].toUpperCase()} 档`;
    const itemLevel = /^ItemLevel (\d+)$|^(?:iLvl) (\d+\+)(?: \((Rare|Magic)\))?$/i.exec(key);
    if (itemLevel) {
      const [, exact, minimum, rarity] = itemLevel;
      const suffix = rarity ? (rarity.toLowerCase() === "rare" ? "（稀有）" : "（魔法）") : "";
      return `物品等级 ${exact ?? minimum}${suffix}`;
    }
    const itemRank = /^Rank ([A-E])(?: - (?:item tier (\d+)|iLvl(\d+\+)))?$/i.exec(key);
    if (itemRank) {
      const [, rank, tier, minimum] = itemRank;
      return `${rank.toUpperCase()} 档${tier ? `：${tier} 阶物品` : minimum ? `：物品等级 ${minimum}` : ""}`;
    }
    const clusterTier = /^Tier (\d+), iLvl(\d+), (\d+(?:-\d+)?) Nodes$/i.exec(key);
    if (clusterTier) {
      const [, tier, minimum, nodes] = clusterTier;
      return `${tier} 档：物品等级 ${minimum}+，${nodes.replace("-", "–")} 个天赋点`;
    }
    const clusterSize = /^Size:([LMS])(?:, nodes:(\d+(?:-\d+)?)(?:, lvl(\d+\+))?)?$/i.exec(key);
    if (clusterSize) {
      const [, size, nodes, minimum] = clusterSize;
      const sizes = { L: "大型", M: "中型", S: "小型" };
      return `${sizes[size.toUpperCase()]}星团珠宝${nodes ? `，${nodes.replace("-", "–")} 个天赋点` : ""}${minimum ? `，物品等级 ${minimum}` : ""}`;
    }
    const splinters = /^(High|Low) Tier Splinters (\d+)\+ Stacks$/i.exec(key);
    if (splinters) return `${splinters[1].toLowerCase() === "high" ? "高档" : "低档"}裂片：至少 ${splinters[2]} 个`;
    const tier = /^T(\d+)$/i.exec(key);
    if (tier) return `第 ${tier[1]} 阶`;
    const campaignLevel = /^Level (\d+)-(\d+)$/i.exec(key);
    if (campaignLevel) return `等级 ${campaignLevel[1]}–${campaignLevel[2]}`;
    const level = /^Lvl:? (\d+(?:-\d+|\+)?)( Gems)?$/i.exec(key);
    if (level) return `等级 ${level[1].replace("-", "–")}${level[2] ? " 的宝石" : ""}`;
    const quality = /^Qual: (\d+%\+?)(?:, Lvl: (\d+))?(?:,? (\(any\)|\(all others\)|not corrupted|selected vaal only))?$/i.exec(key);
    if (quality) {
      const [, percent, gemLevel, qualifier] = quality;
      return `品质 ${percent}${gemLevel ? `，等级 ${gemLevel}` : ""}${gemQualifiers[qualifier?.toLowerCase()] ?? ""}`;
    }
  }

  function translateSavedFilterTooltip(node) {
    const lines = [...node.parentElement.childNodes].filter(child => child.nodeType === Node.TEXT_NODE && child.data.trim());
    const key = node.data.trim().replace(/\s+/g, " ");
    if (lines[1] === node && /^(?:Base Filter:|基础过滤器：|基礎過濾器：)/.test(lines[0].data.trim())) {
      const created = /^Created (\d+) (day|hour|minute|second)s? ago$/.exec(key);
      if (created) return localize(`${created[1]} ${elapsedUnits[created[2]]}前创建`);
    }
    const prefix = "Base Filter: ";
    if (lines[0] !== node || !key.startsWith(prefix)) return;
    const name = node.data.trim().slice(prefix.length);
    const preset = /^(NeverSink) (SC|HC|SSF|Ruthless) (.+)$/.exec(name);
    const level = preset && savedStrictness.exec(preset[3]);
    const heading = localize("基础过滤器：");
    if (!level) return heading + name;
    const [, strictness, style] = level;
    const translatedStyle = style && (style === "Elder" ? "裂界者" : Object.hasOwn(ui, style) ? ui[style] : style);
    const labels = [ui[savedModes[preset[2]]] ?? preset[2], ui[strictness], translatedStyle].filter(Boolean);
    return heading + preset[1] + " · " + labels.map(label => localize(label)).join(" · ");
  }

  function filterRuleCaption(key) {
    const currency = /^Currency (God|High|Mid|Basic) Tier (\d+)( \(\d+\/\d+\))?$/.exec(key);
    if (currency) return `${currencyTiers[currency[1]]}通货第 ${currency[2]} 档${currency[3] ?? ""}`;
    const campaign = /^Currency during leveling (\d+)( early| misc| aug| late)?$/i.exec(key);
    const phase = { early: "（前期）", late: "（后期）", misc: "（杂项）", aug: "（增幅石）" };
    if (campaign) return `练级通货第 ${campaign[1]} 档${phase[campaign[2]?.trim()] ?? ""}`;
    const group = /^(.+?) (?:Tier\s*|T)(\d+[A-Z]?)$/.exec(key);
    if (group && Object.hasOwn(ui, group[1])) return `${ui[group[1]]}第 ${group[2]} 档`;
  }

  function searchResultCaption(key) {
    const caption = name => itemTerm(name) ?? (Object.hasOwn(ui, name) ? ui[name] : undefined) ??
      translateRuleTitle(name) ?? filterRuleCaption(name) ?? name;
    const rule = /^'(.+?)'(?: and (\d+) more)? in '(.+)'$/.exec(key);
    if (rule) return `${caption(rule[1])}${rule[2] ? `等 ${rule[2]} 项` : ""} · ${caption(rule[3])}`;
    const accordion = /^(.+?) \((\d+) rules?\)(?: in '(.+)')?$/.exec(key);
    if (accordion) return `${caption(accordion[1])}（${accordion[2]} 条规则）${accordion[3] ? ` · ${caption(accordion[3])}` : ""}`;
    const [name, context] = key.split(" · ", 2);
    if (context) return `${caption(name)} · ${caption(context)}`;
    const translated = caption(key);
    if (translated !== key) return translated;
  }

  function getTranslation(value, scope, allowTerms) {
    const key = value.trim().replace(/\s+/g, " ");
    if (!key) return value;
    let translation;

    if (scope.closest("#foundCookieDivOuter")) {
      const declined = /^No, thanks \((\d+)\)$/.exec(key);
      if (declined) return replaceText(value, localize(`不用了（${declined[1]}）`));
      if (scope.id === "unstableChangesFound_Info") {
        const summary = /^(?:(\d+) changes?)?(?:, (-?\d+) (day|hour|minute|second)s? ago)?$/.exec(key);
        if (summary) {
          const [, count, time, unit] = summary;
          const parts = [count && `${count} 项更改`, time && `${time} ${elapsedUnits[unit]}前`];
          return replaceText(value, localize(parts.filter(Boolean).join("，")));
        }
      }
    }
    const control = translateClassControl(key, scope);
    if (control) return replaceText(value, control);
    if (scope.matches("select.OperatorSliderDropDown option[value]") && Object.hasOwn(operatorLabels, key)) {
      return replaceText(value, localize(operatorLabels[key]));
    }
    if (scope.matches(".customizerLeftTitleWidth") && key.startsWith("• ") && Object.hasOwn(ui, key.slice(2))) {
      return replaceText(value, localize(`• ${ui[key.slice(2)]}`));
    }
    if (allowTerms && scope.closest(itemContext)) {
      if (scope.closest("#visualOuterDiv .VisualUtilityItemLabel")) translation = customizerPreviewName(key);
      translation ??= itemTerm(key);
      if (!translation) translation = translateItemLabel(key);
      if (translation) return replaceText(value, translation);
    }
    if (scope.matches(".VisualUtilityItemLabel") && scope.closest("[id^=custSearchResCont]")) {
      translation = searchResultCaption(key);
    }
    if (!translation && Object.hasOwn(prose, key) &&
        scope.closest("#homeWelcomeIntroContainer,#CodeDiv h3:has(a[href='/Profile'])")) {
      translation = prose[key];
    }
    if (!translation && Object.hasOwn(overview, key) && scope.closest(".SSItemDescription")) {
      translation = overview[key];
    }
    if (!translation && Object.hasOwn(ruleLabels, key) &&
        scope.closest(".ModalBox_Content td:first-child,.VisualUtilityItemHoverLabelUnique b")) {
      translation = ruleLabels[key];
    }
    if (!translation && scope.closest("[id^=VisualDivEntryTitle]")) {
      translation = translateRuleTitle(key);
    }
    if (key === "Elder" && scope.closest('#start_CurrentStyleBtnLabel,[id="Overview_BaseFilterOptionElder"]')) {
      translation = "裂界者";
    }
    if (!translation && Object.hasOwn(ui, key)) {
      if (active === "zh-TW" && ui[key] === terms[key] && Object.hasOwn(traditional.terms, key)) {
        return replaceText(value, traditional.terms[key]);
      }
      translation = ui[key];
    }
    if (!translation && allowTerms && scope.closest(".buildWizardButton > span")) {
      const name = itemTerm(key);
      if (name) return replaceText(value, name);
    }
    if (!translation && /[a-z]/i.test(key)) {
      const tier = /^([A-GS](?:\+[A-GS])*[+-]?)[ -]Tier(:?)$/i.exec(key);
      const numbered = /^Tier (\d+)(:?)$/.exec(key);
      const nodes = /^(\d+(?:-\d+)?) Nodes$/.exec(key);
      const zone = /^Zone Level: (\d+)$/.exec(key);
      if (tier) translation = `${tier[1].toUpperCase()} 档${tier[2] ? "：" : ""}`;
      if (numbered) translation = `${numbered[1]} 档${numbered[2] ? "：" : ""}`;
      if (nodes) translation = `${nodes[1]} 个天赋点`;
      if (zone) translation = `区域等级：${zone[1]}`;
      const elapsed = /^(\d+) (day|hour|minute|second)s? ago$/.exec(key);
      if (elapsed && scope.closest("[id^=profileSaveStateDate]")) {
        translation = `${elapsed[1]} ${elapsedUnits[elapsed[2]]}前`;
      }
      const version = /^Version (\d+(?:\.\d+)+), ([A-Z][a-z]+) (\d+)(?:st|nd|rd|th)$/.exec(key);
      if (version && scope.closest("footer") && months.includes(version[2])) {
        translation = `版本 ${version[1]}，${months.indexOf(version[2]) + 1} 月 ${version[3]} 日`;
      }
      if (scope.matches(".VisualUtilityItemHoverBoxLabelBlue.VisualUtilityItemHoverBoxStatValueLabel")) {
        const words = key.split(" ").map(word => word[0].toUpperCase() + word.slice(1));
        if (words.every(word => Object.hasOwn(appearanceWords, word))) {
          translation = words.map(word => appearanceWords[word]).join("");
        }
      }
      if (scope.closest(".VisualUtilityItemHoverLabelUnique b,.ModalBox_Content td:first-child")) {
        translation ??= filterRuleCaption(key);
      }
      if (scope.matches("h3") && scope.closest("#globalSearchResults,.ModalBox_Content")) {
        const noRules = /^No filter rules found for '(.+)'\.$/.exec(key);
        if (noRules) return replaceText(value, localize("未找到匹配的过滤规则") + `「${noRules[1]}」。`);
      }
      if (scope.matches(".VisualUtilityItemHoverDiv .VisualUtilityItemHoverBoxLabel")) {
        const rule = /^(Reduced highlight on|Hidden starting with|Hides items starting with|Disabled starting with) (.+)$/.exec(key);
        if (rule && Object.hasOwn(ui, rule[2])) translation = strictnessInfo[rule[1]](ui[rule[2]]);
      }
    }
    if (!translation) return value;
    const localized = localize(translation).replace(/\{([^{}]+)\}/g, (_, name) => itemTerm(name) ?? name);
    return replaceText(value, localized);
  }

  function translateItemLabel(key) {
    const properties = [];
    const tier = / \(Tier (\d+)\)$/.exec(key);
    let name = tier ? key.slice(0, tier.index) : key;
    let translated = tier && name === "Map" ? localize("地图") : itemTerm(name);
    while (!translated) {
      const prefix = itemPrefixes.exec(name) ?? /^(\d+\s*[x×])\s+/i.exec(name);
      if (!prefix) return;
      properties.push(Object.hasOwn(ui, prefix[1]) ? localize(ui[prefix[1]]) : prefix[1]);
      name = name.slice(prefix[0].length);
      translated = itemTerm(name);
    }
    return [...properties, translated].join(" ") + (tier ? localize(`（${tier[1]} 阶）`) : "");
  }

  function read(node, attribute) {
    if (attribute === effectContent) return node.textContent;
    return attribute ? node.getAttribute(attribute) : node.data;
  }

  function write(node, attribute, value) {
    if (attribute === effectContent) {
      if (Array.isArray(value)) node.replaceChildren(...value);
      else node.textContent = value;
    } else if (attribute) {
      if (value === null) node.removeAttribute(attribute);
      else node.setAttribute(attribute, value);
    }
    else node.data = value;
  }

  function updateEffect(label) {
    const entries = originals.get(label);
    const previous = entries?.get(effectContent);
    if (previous?.translated === label.textContent) return true;
    const children = [...label.childNodes];
    if (children.some(node => node.nodeType !== Node.TEXT_NODE && node.nodeName !== "BR")) return false;
    const key = children.map(node => node.nodeName === "BR" ? " " : node.data)
      .join("").trim().replace(/\s+/g, " ").toLowerCase();
    if (!Object.hasOwn(effects, key)) {
      entries?.delete(effectContent);
      if (entries?.size === 0) originals.delete(label);
      return false;
    }
    const translated = active === "zh-TW" && Object.hasOwn(traditional.effects, key)
      ? traditional.effects[key] : localize(effects[key]);
    const changes = entries ?? new Map();
    changes.set(effectContent, { source: children, translated });
    originals.set(label, changes);
    write(label, effectContent, translated);
    return true;
  }

  function updateToast(toast) {
    const text = toast.innerText.trim();
    const warning = /^Your browser extension might be causing issues: Failed to fetch(?: \(x(\d+)\))?$/.exec(text);
    if (warning) {
      toast.setAttribute("data-filterblade-zh-toast", localize(`浏览器扩展可能影响了网页。\n请求失败${warning[1] ? `（×${warning[1]}）` : ""}`));
    } else {
      toast.removeAttribute("data-filterblade-zh-toast");
    }
  }

  function update(node, attribute = "") {
    const scope = attribute ? node : node.parentElement;
    const entries = originals.get(node);
    const previous = entries?.get(attribute);
    const current = read(node, attribute);
    const unsafe = !scope || scope.closest(blocked) ||
      (!attribute && scope.closest("option:not([value])"));

    const suggestion = attribute === "label";
    if (unsafe || (current === null && !suggestion)) {
      if (previous && current === previous.translated) write(node, attribute, previous.source);
      entries?.delete(attribute);
      if (entries?.size === 0) originals.delete(node);
      return;
    }
    if (previous?.translated === current) return;
    const savedFilter = !attribute && scope.id === "hoverBox" && translateSavedFilterTooltip(node);
    const translated = suggestion
      ? itemTerm(node.value) || current
      : savedFilter ? replaceText(current, savedFilter) : getTranslation(current, scope, attribute !== "placeholder");
    if (translated === current) {
      entries?.delete(attribute);
      if (entries?.size === 0) originals.delete(node);
      return;
    }
    const changes = entries ?? new Map();
    changes.set(attribute, { source: current, translated });
    originals.set(node, changes);
    write(node, attribute, translated);
  }

  function translateTree(root) {
    if (!root.isConnected) return;
    const element = root.nodeType === Node.TEXT_NODE ? root.parentElement : root;
    const toast = element?.closest?.("#smallMessageBoxContainer .smallMessageBox");
    if (toast) {
      updateToast(toast);
      return;
    }
    if (root.nodeType === Node.TEXT_NODE) {
      if (element?.matches(effectLabel) && updateEffect(element)) return;
      update(root);
      return;
    }
    if (root.nodeType !== Node.ELEMENT_NODE || root.closest(blocked)) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (node.nodeType === Node.ELEMENT_NODE && node.matches(blocked)) {
          return NodeFilter.FILTER_REJECT;
        }
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    for (let node = root; node; node = walker.nextNode()) {
      if (node.nodeType === Node.TEXT_NODE) update(node);
      else if (node.matches("#smallMessageBoxContainer .smallMessageBox")) updateToast(node);
      else if (node.matches(effectLabel) && updateEffect(node)) continue;
      else if (node.matches(baseSuggestion) && isBaseInput(node.parentElement.previousElementSibling)) {
        update(node, "label");
      }
      else if (node.matches(attributeSelector) || originals.has(node)) {
        for (const attribute of attributes) update(node, attribute);
      }
    }
  }

  function restore(node, entries) {
    for (const [attribute, { source, translated }] of entries) {
      if (read(node, attribute) === translated) write(node, attribute, source);
    }
    originals.delete(node);
  }

  function flush() {
    scheduled = false;
    const root = document.documentElement;
    const poe1 = isPoe1();
    const nextFont = poe1 && font !== "system" ? font : null;
    const fontAttribute = "data-filterblade-zh-font";
    if (root.getAttribute(fontAttribute) !== nextFont) {
      if (nextFont) root.setAttribute(fontAttribute, nextFont);
      else root.removeAttribute(fontAttribute);
    }
    const next = language !== "en" && poe1 ? language : null;
    if (active !== next) {
      for (const [node, entries] of originals) restore(node, entries);
      active = next;
      root.classList.toggle("filterblade-zh-active", Boolean(active));
      if (active) {
        root.setAttribute("data-filterblade-zh-language", active);
        pending.add(root);
      } else {
        root.removeAttribute("data-filterblade-zh-language");
      }
    }
    if (!active) {
      pending.clear();
      return;
    }
    if (needsPrune) {
      for (const [node, entries] of originals) {
        const scope = node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
        if (!node.isConnected || scope?.closest(blocked)) restore(node, entries);
      }
      needsPrune = false;
    }
    for (const root of pending) {
      let ancestor = root.parentElement;
      while (ancestor && !pending.has(ancestor)) ancestor = ancestor.parentElement;
      if (!ancestor) translateTree(root);
    }
    pending.clear();
  }

  function schedule() {
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(flush);
  }

  function onMutations(records) {
    let removed = false;
    if (active) {
      for (const record of records) {
        if (record.type === "childList") {
          for (const node of record.addedNodes) pending.add(node);
          if (record.removedNodes.length) removed = true;
        } else {
          const attribute = record.attributeName ?? "";
          const current = read(record.target, attribute);
          if (originals.get(record.target)?.get(attribute)?.translated !== current) {
            pending.add(record.target);
          }
        }
      }
    }
    needsPrune ||= removed;
    if (pending.size || !active || removed) schedule();
  }

  async function start() {
    const saved = await chrome.storage.local.get(preferences.keys);
    language = preferences.language(saved);
    font = preferences.font(saved);
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "local" && preferences.keys.some(key => Object.hasOwn(changes, key))) {
        for (const key of preferences.keys) {
          if (Object.hasOwn(changes, key)) saved[key] = changes[key].newValue;
        }
        language = preferences.language(saved);
        font = preferences.font(saved);
        schedule();
      }
    });
    observer.observe(document.documentElement, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: attributes,
    });
    window.addEventListener("popstate", schedule);
    window.addEventListener("pageshow", schedule);
    document.addEventListener("keydown", event => {
      if (!active || !(event.target instanceof Element) || !isBaseInput(event.target)) return;
      if (event.isComposing || event.keyCode === 229) composingBaseKeys.add(event.target);
      else composingBaseKeys.delete(event.target);
    }, true);
    document.addEventListener("click", onBaseSubmit, true);
    document.addEventListener("keyup", onBaseSubmit, true);
    document.addEventListener(searchQueryEvent, onSearchQuery);
    // The site uses pushState and sometimes runs it without changing the DOM.
    let url = location.href;
    setInterval(() => {
      if (url === location.href) return;
      url = location.href;
      schedule();
    }, 350);
    schedule();
  }

  start().catch(error => console.warn("FilterBlade PoE1 中文", error));
})();
