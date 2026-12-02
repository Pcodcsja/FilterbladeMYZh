import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const live = process.argv.includes("--live");
const audit = process.argv.includes("--audit");
const chrome = process.env.FILTERBLADE_CHROME ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const extension = fileURLToPath(new URL("../extension", import.meta.url));
const profile = await mkdtemp(join(resolve(tmpdir()), "filterblade-zh-test-"));
const browser = spawn(chrome, [
  `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", "--headless=new",
  "--remote-debugging-pipe", "--enable-unsafe-extension-debugging", "about:blank",
], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"], windowsHide: true });
const pending = new Map();
const listeners = new Map();
let buffer = "";
let messageId = 0;

browser.stdio[4].setEncoding("utf8");
browser.stdio[4].on("data", chunk => {
  buffer += chunk;
  let end;
  while ((end = buffer.indexOf("\0")) !== -1) {
    const message = JSON.parse(buffer.slice(0, end));
    buffer = buffer.slice(end + 1);
    if (!message.id) {
      listeners.get(`${message.sessionId}:${message.method}`)?.(message.params);
      continue;
    }
    pending.get(message.id)?.(message);
    pending.delete(message.id);
  }
});

function call(method, params = {}, sessionId) {
  return new Promise((resolve, reject) => {
    const id = ++messageId;
    const timeout = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`Chrome did not reply to ${method}`));
    }, 12000);
    pending.set(id, ({ result, error }) => {
      clearTimeout(timeout);
      if (error) reject(new Error(`${method}: ${error.message}`));
      else resolve(result);
    });
    browser.stdio[3].write(`${JSON.stringify({ id, method, params, sessionId })}\0`);
  });
}

async function createPage(url = "about:blank") {
  const { targetId } = await call("Target.createTarget", { url });
  const { sessionId } = await call("Target.attachToTarget", { targetId, flatten: true });
  return {
    send: (method, params) => call(method, params, sessionId),
    on: (method, listener) => listeners.set(`${sessionId}:${method}`, listener),
    async evaluate(expression) {
      const response = await call("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId);
      if (response.exceptionDetails) throw new Error(response.exceptionDetails.exception?.description);
      return response.result.value;
    },
  };
}

async function until(page, expression, seconds = 12) {
  const deadline = Date.now() + seconds * 1000;
  do {
    if (await page.evaluate(expression)) return;
    await new Promise(resolve => setTimeout(resolve, 200));
  } while (Date.now() < deadline);
  throw new Error(`Expected ${expression}. Page: ${await page.evaluate("location.href + ' ' + document.body?.innerText.slice(0, 450)")}`);
}

async function auditEnglish(page, name, selector = "body") {
  if (!audit) return;
  const snippets = await page.evaluate(`(() => {
    const root = document.querySelector(${JSON.stringify(selector)});
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const lines = new Set();
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const element = node.parentElement;
      const text = node.data.trim().replace(/\\s+/g, ' ');
      if (!/[a-z]{3}/i.test(text) || /[\\u3400-\\u9fff]/.test(text) || text.length < 3 ||
          element.closest('svg,script,style,.VisualUtilityItemHoverDiv') ||
          getComputedStyle(element).visibility === 'hidden' || !element.getClientRects().length) continue;
      lines.add(text);
    }
    return [...lines];
  })()`);
  console.log(`AUDIT ${name} (${snippets.length})\n${snippets.join("\n")}`);
}

try {
  const alreadyOpen = await createPage();
  const existingUrl = "https://filterblade.xyz/?game=Poe1";
  const existingMarkup = '<!doctype html><meta charset="utf-8"><h1>Customize</h1>';
  alreadyOpen.on("Fetch.requestPaused", ({ requestId }) => {
    void alreadyOpen.send("Fetch.fulfillRequest", {
      requestId, responseCode: 200, responseHeaders: [{ name: "Content-Type", value: "text/html" }],
      body: Buffer.from(existingMarkup).toString("base64"),
    });
  });
  await alreadyOpen.send("Fetch.enable", { patterns: [{ urlPattern: existingUrl, resourceType: "Document" }] });
  await alreadyOpen.send("Page.navigate", { url: existingUrl });
  await until(alreadyOpen, "document.querySelector('h1')?.textContent === 'Customize'");
  await alreadyOpen.evaluate("window.openBeforeExtension = true");
  const { id } = await call("Extensions.loadUnpacked", { path: extension });
  await until(alreadyOpen, "document.querySelector('h1')?.textContent === '自定义'");
  assert.equal(await alreadyOpen.evaluate("window.openBeforeExtension"), true);
  let popup = await createPage(`chrome-extension://${id}/popup.html`);
  await until(popup, "document.querySelector('#language')?.value === 'zh-CN' && !document.querySelector('#language').disabled");
  assert.equal(await popup.evaluate("document.querySelector('#font').value"), "system");
  assert.equal(await popup.evaluate("document.querySelector('.author-watermark')?.textContent"), "MY木弈");
  assert.equal(await popup.evaluate("document.querySelector('h1').textContent"), "FilterBlade");
  const gameLinks = "[...document.querySelectorAll('.game-links a')]";
  const footerLinks = "[...document.querySelectorAll('.footer-links a')]";
  assert.deepEqual(await popup.evaluate(`${gameLinks}.map(link => [link.textContent, link.href])`), [
    ["打开 PoE1", "https://www.filterblade.xyz/?game=Poe1"],
    ["打开 PoE2", "https://www.filterblade.xyz/?game=Poe2"],
  ]);
  assert.deepEqual(await popup.evaluate(`${footerLinks}.map(link => [link.textContent, link.href])`), [
    ["github", "https://github.com/Pcodcsja/FilterbladeMYZh"],
    ["MY木弈", "https://space.bilibili.com/321224048"],
  ]);
  const [firstGame, secondGame, firstFooter, secondFooter] = await popup.evaluate(
    `[...${gameLinks}, ...${footerLinks}].map(link => link.getBoundingClientRect().toJSON())`,
  );
  assert.equal(firstGame.top, secondGame.top);
  assert.ok(firstGame.right < secondGame.left && firstFooter.right < secondFooter.left);
  assert.ok(firstFooter.top > firstGame.bottom);
  assert.equal(await popup.evaluate("document.querySelector('#font-credit')"), null);
  assert.equal(await popup.evaluate("FilterBladeZhPreferences.language({filterBladeZhEnabled: false})"), "en");
  async function setLanguage(language) {
    await popup.evaluate(`(() => {
      const select = document.querySelector('#language');
      select.value = ${JSON.stringify(language)};
      select.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await until(popup, `document.documentElement.lang === ${JSON.stringify(language)} && !document.querySelector('#language').disabled`);
  }
  async function setFont(font) {
    await popup.evaluate(`(() => {
      const select = document.querySelector('#font');
      select.value = ${JSON.stringify(font)};
      select.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await until(popup, `document.querySelector('#font').value === ${JSON.stringify(font)} && !document.querySelector('#font').disabled`);
  }
  const setEnabled = enabled => setLanguage(enabled ? "zh-CN" : "en");

  await setLanguage("zh-TW");
  assert.deepEqual(await popup.evaluate(`${gameLinks}.map(link => link.textContent)`), ["開啟 PoE1", "開啟 PoE2"]);
  await until(alreadyOpen, "document.querySelector('h1')?.textContent === '自訂'");
  // Chrome's CDP-loaded extension is temporary. Remove and load it again to
  // exercise reinjection into the same document with an invalidated context.
  await call("Extensions.uninstall", { id });
  await until(alreadyOpen, "document.querySelector('h1')?.textContent === 'Customize'");
  assert.equal((await call("Extensions.loadUnpacked", { path: extension })).id, id);
  popup = await createPage(`chrome-extension://${id}/popup.html`);
  await until(popup, "document.querySelector('#language')?.value === 'zh-CN' && !document.querySelector('#language').disabled");
  await until(alreadyOpen, "document.querySelector('h1')?.textContent === '自定义'");
  await setLanguage("en");
  await until(alreadyOpen, "document.querySelector('h1')?.textContent === 'Customize'");
  assert.equal(await alreadyOpen.evaluate("window.openBeforeExtension"), true);
  await setLanguage("zh-CN");
  await until(alreadyOpen, "document.querySelector('h1')?.textContent === '自定义'");
  console.log("Verified translation of the same document after install, removal and reinstallation");

  const page = await createPage();
  page.on("Log.entryAdded", ({ entry }) => {
    if (entry.level === "error" && /font/i.test(entry.text)) console.log(entry.text);
  });
  await page.send("Log.enable");
  if (!live) {
    const html = Buffer.from('<!doctype html><meta charset="utf-8"><h1>Customize</h1>').toString("base64");
    page.on("Fetch.requestPaused", ({ requestId }) => {
      void page.send("Fetch.fulfillRequest", {
        requestId, responseCode: 200, responseHeaders: [{ name: "Content-Type", value: "text/html" }], body: html,
      });
    });
    await page.send("Fetch.enable", { patterns: [{ urlPattern: "https://www.filterblade.xyz/*", resourceType: "Document" }] });
  }
  await page.send("Page.navigate", { url: "https://www.filterblade.xyz/?game=Poe1" });
  await until(page, "document.body?.innerText.includes('自定义')", live ? 60 : 12);
  console.log("PoE1 translated; extension and popup loaded in Chrome");

  await page.evaluate(`(() => {
    const fixture = document.createElement('section');
    fixture.id = 'extension-test';
    fixture.innerHTML = \`<button title="Download">Customize</button>
      <label class="VisualUtilityItemLabel">12x Divine Orb</label>
      <label class="VisualUtilityItemLabel">Mageblood</label>
      <label class="VisualUtilityItemLabel">Superior Murder Mitts (Tier 2)</label>
      <label id="threadTest" class="VisualUtilityItemLabel">Abyss Thread</label>
      <label id="sacredTest" class="VisualUtilityItemLabel">Sacred Orb</label>
      <label id="waystoneTest" class="VisualUtilityItemLabel">Waystone (Tier 15)</label>
      <label id="poe2GroupTest">Waystones, Tablets &amp; Content Keys</label>
      <label id="poe2EffectTest" class="VisualUtilityItemHoverBoxLabel" style="white-space: pre-line">Armour: +20 to maximum Runic Ward<br>Armour (Bonded): 15% increased Global Armour, Evasion and Energy Shield</label>
      <label id="ancientTest" class="VisualUtilityItemLabel">Ancient Orb</label>
      <label id="baseTest" class="VisualUtilityItemLabel">Murder Mitts</label>
      <label id="twOnlyTest" class="VisualUtilityItemLabel">Veiled Scarab</label>
      <label id="emptyRuleTest" class="VisualUtilityItemLabel">Rule empty</label>
      <input type="text" value="Normal" placeholder="Search">
      <select><option>Normal</option><option value="strict">Strict</option></select>
      <div id="LS_ItemConfig_SidePanel">
        <select id="LootSim_ItemPreviewer_DropDowncategory"><option disabled value="null">&lt;select category&gt;</option><option value="One Hand Melee Weapons">One Hand Melee Weapons</option></select>
        <select id="LootSim_ItemPreviewer_DropDownClass"><option value="Claws">Claws</option></select>
        <select id="LootSim_ItemPreviewer_DropDownBaseType"><option value="Gemini Claw">Gemini Claw</option></select>
        <label>MemStrands</label><input placeholder="Mods" value="None">
      </div>
      <label id="LS_QuickEditor_CurrentInfoLabel">Exotic Bases Rank B</label>
      <select id="VisualEditor_MapIconColorDropDownTest"><option value="Orange">Color: Orange</option></select>
      <button class="sp-choose">choose</button>
      <textarea id="popUpSaveStateInput_descriptionTest" placeholder="Description (optional)">Download</textarea>
      <select id="dlScreen_SelectSyncTarget"><option value="new">&lt;Create new Sync-Target&gt;</option><option value="42">Download</option></select>
      <div id="custSearchResContTest">
        <label class="VisualUtilityItemLabel">Divine Orb · Stacked Divination Cards</label>
        <label class="VisualUtilityItemLabel">Divine Orb · Divination Cards New</label>
        <label class="VisualUtilityItemLabel">Divine Orb · Untiered Divination Cards</label>
        <label class="VisualUtilityItemLabel">Divine Orb · +1 Skill Gem Recipe (Physical)</label>
        <label class="VisualUtilityItemLabel">Divine Orb · +1 Skill Gem Recipe (Fire)</label>
        <label class="VisualUtilityItemLabel">Divine Orb · 85 normal crafting bases T1</label>
        <label class="VisualUtilityItemLabel">Divine Orb · Tier 1 rares</label>
        <label class="VisualUtilityItemLabel">Divine Orb · Fated Rank A Gear</label>
      </div>
      <div contenteditable>Hide</div><pre>Show\n  BaseType == "Divine Orb"</pre>
      <label id="profileSaveStateDateTest" title="Last modified">230 days ago</label>
      <label id="profileSaveStateNameTest">230 days ago</label>
      <div id="hoverBox">Base Filter: NeverSink SC Uber Strict Normal<br><br>Created 256 days ago<br><br>Created 12 days ago</div>
      <div id="MultiTierThresholdEditorTableContainerMultiTierThresholdEditorStackedCurrency_test">
        <div><span>Tier</span><span>StackSize</span></div><span class="TTTrigger">Currency God Tier 1</span>
      </div>
      <div id="MultiTierThresholdEditorVeContainer"><span>Use the 'General Currency' section to change which item is in which tier.<br>Click any item above to edit its appearance:</span><h2>Currency High Tier 2</h2></div>
      <table><thead><tr><th class="BTM_TableHeader">Boots</th><th class="BTM_TableHeader">Gloves</th><th class="BTM_TableHeader">Helmets</th></tr></thead></table>
      <div id="foundCookieDivOuter"><label id="unstableChangesFound_Info">3 changes, 15 minutes ago</label><button id="extensionSaveDecline">No, thanks (4)</button></div>
      <div class="VisualControlSortableList">
        <div data-sortlistelevalue="Map (Tier 14)"><div><label>Map (Tier 14)</label></div></div>
        ${["Coursing Current Support", "Communion Support", "Crystalfall Support", "Item Quantity Support", "Pact of Beidat", "Pact of Ghorr", "Pact of K'Tash", "Pact of Lycia"].map(name => `<div data-sortlistelevalue="${name}"><div><label>${name}</label></div></div>`).join("")}
      </div>
      <label id="effectTest" class="VisualUtilityItemHoverBoxLabel" style="white-space: pre-line">Creates an imprint of an item for later restoration<br>The imprint can't be applied to Fractured Items</label>
      <div id="visualOuterDiv"><label id="placeholderAxe" class="VisualUtilityItemLabel">Spectral Axe</label></div>
      <button id="CheckBoxButtonCompactBtnTest">Bows, Quivers and 2 other(s)</button>
      <div class="CheckBoxButtons"><span id="casterHeadingTest">Caster Weapon:</span></div>
      <div id="VisualEditor_EntryStyleNameTest">theme: custom</div>
      <select id="EntrySelectorTest"><option value="c21.leveling.rares.armors">Override: Leveling - Rares - Armour Pieces (and all rules below)</option></select>
      <div id="smallMessageBoxContainer">
        <div class="smallMessageBox" id="uploadSuccessTest"><label>Successfully uploaded filter! It should arrive inGame instantly. Check the inGame 'Last Update' date of the filter to verify you're actually using the new version.</label></div>
        <div class="smallMessageBox" id="savingCompleteTest"><label>Saving complete!</label></div>
      </div>
      <div class="VisualUtilityItemHoverFilterEntryDiv">Hide</div>\`;
    document.body.append(fixture);
  })()`);
  const fixture = selector => `document.querySelector('#extension-test ${selector}')`;
  await until(page, `${fixture("button")}.textContent === '自定义'`);
  assert.equal(await page.evaluate(`${fixture("button")}.title`), "下载");
  assert.equal(await page.evaluate(`${fixture("label")}.textContent`), "12x 神圣石");
  assert.equal(await page.evaluate(`${fixture("label:nth-of-type(2)")}.textContent`), "法师之血");
  assert.equal(await page.evaluate(`${fixture("#sacredTest")}.textContent`), "崇神石");
  assert.equal(await page.evaluate(`${fixture("#ancientTest")}.textContent`), "远古石");
  assert.equal(await page.evaluate(`${fixture("#baseTest")}.textContent`), "暗影者护手");
  assert.equal(await page.evaluate(`${fixture("#twOnlyTest")}.textContent`), "Veiled Scarab");
  assert.match(await page.evaluate(`${fixture("label:nth-of-type(3)")}.textContent`), /^精良的 [\u3400-\u9fff]+（2 阶）$/u);
  assert.equal(await page.evaluate(`${fixture("input")}.value`), "Normal");
  assert.equal(await page.evaluate(`${fixture("input")}.placeholder`), "搜索");
  assert.equal(await page.evaluate(`${fixture("select")}.value`), "Normal");
  assert.equal(await page.evaluate(`${fixture("option[value]")}.value`), "strict");
  assert.equal(await page.evaluate(`${fixture("option[value]")}.textContent`), "严格");
  const simOptions = `[...${fixture("#LS_ItemConfig_SidePanel")}.querySelectorAll('option')].map(option => [option.value, option.label])`;
  assert.deepEqual(await page.evaluate(simOptions), [["null", "请选择类别"], ["One Hand Melee Weapons", "单手近战武器"], ["Claws", "爪"], ["Gemini Claw", "双子战爪"]]);
  assert.equal(await page.evaluate(`${fixture("#LootSim_ItemPreviewer_DropDownBaseType")}.selectedOptions[0].textContent`), "Gemini Claw");
  const simEditorLabels = `[${fixture("#LS_ItemConfig_SidePanel label")}.textContent, ${fixture("#LS_ItemConfig_SidePanel input")}.placeholder,
    ${fixture("#LS_QuickEditor_CurrentInfoLabel")}.textContent, ${fixture("#VisualEditor_MapIconColorDropDownTest")}.selectedOptions[0].label]`;
  assert.deepEqual(await page.evaluate(simEditorLabels), ["记忆丝缕", "词缀", "B 级特殊基底", "颜色：橙色"]);
  assert.equal(await page.evaluate(`${fixture("#LS_ItemConfig_SidePanel input")}.value`), "None");
  assert.equal(await page.evaluate(`${fixture(".sp-choose")}.textContent`), "确定");
  const exportDescription = fixture("#popUpSaveStateInput_descriptionTest");
  const syncTargets = `[...${fixture("#dlScreen_SelectSyncTarget")}.options].map(option => [option.value, option.label])`;
  const searchCaptions = `[...${fixture("#custSearchResContTest")}.querySelectorAll('label')].map(label => label.textContent.split(' · ')[1])`;
  assert.equal(await page.evaluate(`${exportDescription}.placeholder`), "说明（选填）");
  assert.deepEqual(await page.evaluate(syncTargets), [["new", "〈创建新的同步目标〉"], ["42", "Download"]]);
  assert.deepEqual(await page.evaluate(searchCaptions), ["堆叠命运卡", "新增命运卡", "未分档命运卡", "+1 技能宝石配方（物理）",
    "+1 技能宝石配方（火焰）", "85 物等普通制作基底第 1 档", "第 1 档稀有装备", "A 档命运强化装备"]);
  assert.equal(await page.evaluate(`${fixture("[contenteditable]")}.textContent`), "Hide");
  assert.equal(await page.evaluate(`${fixture(".VisualUtilityItemHoverFilterEntryDiv")}.textContent`), "Hide");
  assert.equal(await page.evaluate(`${fixture("pre")}.textContent`), 'Show\n  BaseType == "Divine Orb"');
  assert.equal(await page.evaluate(`${fixture("#profileSaveStateDateTest")}.textContent`), "230 天前");
  assert.equal(await page.evaluate(`${fixture("#profileSaveStateDateTest")}.title`), "上次修改");
  assert.equal(await page.evaluate(`${fixture("#profileSaveStateNameTest")}.textContent`), "230 days ago");
  const tooltipLines = `[...${fixture("#hoverBox")}.childNodes].filter(node => node.nodeType === 3).map(node => node.data)`;
  const stackTableLabels = `[...${fixture("[id^=MultiTierThresholdEditorTableContainer]")}.querySelectorAll('span')].map(label => label.textContent)`;
  const stackEditor = fixture("#MultiTierThresholdEditorVeContainer");
  assert.deepEqual(await page.evaluate(stackTableLabels), ["分档", "堆叠数量", "顶级通货第 1 档"]);
  assert.equal(await page.evaluate(`${stackEditor}.querySelector('h2').textContent`), "高级通货第 2 档");
  assert.equal(await page.evaluate(`${stackEditor}.querySelector('span').innerText`), "可在「常见通货」中调整各物品所属的分档。\n点击上方任一物品可编辑其外观。");
  assert.deepEqual(await page.evaluate(tooltipLines), ["基础过滤器：NeverSink · 普通模式 · 极度严格 · 普通", "256 天前创建", "Created 12 days ago"]);
  const matrixHeaders = "[...document.querySelectorAll('#extension-test .BTM_TableHeader')].map(header => header.textContent)";
  assert.deepEqual(await page.evaluate(matrixHeaders), ["靴子", "手套", "头盔"]);
  await page.evaluate(`${fixture("#hoverBox")}.innerHTML = 'Base Filter: Solo Self-Found Soft Velvet<br><br>Created 108 days ago'`);
  await until(page, `${tooltipLines}[0] === '基础过滤器：独狼模式 · 宽松 · 丝绒'`);
  assert.deepEqual(await page.evaluate(tooltipLines), ["基础过滤器：独狼模式 · 宽松 · 丝绒", "108 天前创建"]);
  await page.evaluate(`${fixture("#hoverBox")}.firstChild.data = 'Base Filter: Solo Self-Found Custom Velvet'`);
  await until(page, `${tooltipLines}[0] === '基础过滤器：独狼模式 · 自定义 · 丝绒'`);
  assert.equal(await page.evaluate(`${fixture("#unstableChangesFound_Info")}.textContent`), "3 项更改，15 分钟前");
  assert.equal(await page.evaluate(`${fixture("#extensionSaveDecline")}.textContent`), "不用了（4）");
  await page.evaluate(`${fixture("#extensionSaveDecline")}.innerText = 'No, thanks (3)'`);
  await until(page, `${fixture("#extensionSaveDecline")}.textContent === '不用了（3）'`);
  const tierChips = "[...document.querySelectorAll('#extension-test [data-sortlistelevalue] label')].map(label => label.textContent)";
  assert.deepEqual(await page.evaluate(tierChips), ["地图（14 阶）", "冰电奔涌（辅）", "神圣宗派（辅）", "水晶陨落（辅）", "物品数量增幅（辅）", "贝达特契约", "咕尔契约", "科塔席契约", "莉西娅契约"]);
  assert.equal(await page.evaluate(`${fixture("[data-sortlistelevalue]")}.dataset.sortlistelevalue`), "Map (Tier 14)");
  assert.equal(await page.evaluate(`${fixture("#effectTest")}.textContent`), "制作物品的拓印，供日后恢复。\n拓印无法用于破裂物品。");
  assert.equal(await page.evaluate(`${fixture("#threadTest")}.textContent`), "深渊丝线");
  assert.equal(await page.evaluate(`${fixture("#emptyRuleTest")}.textContent`), "规则为空");
  assert.match(await page.evaluate(`getComputedStyle(${fixture("#threadTest")}).fontFamily`), /Microsoft YaHei/);
  async function verifyFont(family, text) {
    const element = fixture("#threadTest");
    const expected = JSON.stringify(family);
    await until(page, `getComputedStyle(${element}).fontFamily.includes(${expected})`);
    const font = JSON.stringify(`16px "${family}"`);
    assert.equal(await page.evaluate(`document.fonts.load(${font}, ${JSON.stringify(text)}).then(faces => faces.some(face => face.status === 'loaded'))`), true);
    assert.equal(await page.evaluate(`${element}.textContent`), text);
  }
  await setFont("pico");
  await verifyFont("FilterBlade Pico", "深渊丝线");
  await setFont("misans");
  await verifyFont("FilterBlade MiSans SC", "深渊丝线");
  await setLanguage("zh-TW");
  await until(page, `${fixture("#threadTest")}.textContent === '深淵綢帶'`);
  assert.deepEqual(await page.evaluate(simOptions), [["null", "請選擇類別"], ["One Hand Melee Weapons", "單手近戰武器"], ["Claws", "爪"], ["Gemini Claw", "雙子戰爪"]]);
  assert.deepEqual(await page.evaluate(simEditorLabels), ["記憶絲縷", "詞綴", "B 級特殊基底", "顏色：橙色"]);
  assert.equal(await page.evaluate(`${exportDescription}.placeholder`), "說明（選填）");
  assert.equal(await page.evaluate(`${exportDescription}.value`), "Download");
  assert.deepEqual(await page.evaluate(syncTargets), [["new", "〈建立新的同步目標〉"], ["42", "Download"]]);
  const traditionalSearchCaptions = await page.evaluate(searchCaptions);
  assert.ok(traditionalSearchCaptions.every(caption => /\p{Script=Han}/u.test(caption)));
  assert.deepEqual(traditionalSearchCaptions.slice(0, 3), ["堆疊命運卡", "新增命運卡", "未分檔命運卡"]);
  assert.deepEqual(await page.evaluate(stackTableLabels), ["分檔", "堆疊數量", "頂級通貨第 1 檔"]);
  assert.equal(await page.evaluate(`${stackEditor}.querySelector('h2').textContent`), "高級通貨第 2 檔");
  assert.equal(await page.evaluate(`${stackEditor}.querySelector('span').innerText`), "可在「常見通貨」中調整各物品所屬的分檔。\n點擊上方任一物品可編輯其外觀。");
  assert.equal(await page.evaluate(`${fixture("#sacredTest")}.textContent`), "聖玉");
  assert.equal(await page.evaluate(`${fixture("#ancientTest")}.textContent`), "古變石");
  assert.deepEqual(await page.evaluate(tooltipLines), ["基礎過濾器：獨狼模式 · 自訂 · 絲絨", "108 天前建立"]);
  assert.deepEqual(await page.evaluate(matrixHeaders), ["鞋子", "手套", "頭部"]);
  await page.evaluate(`${fixture("#hoverBox")}.firstChild.data = 'Base Filter: Solo Self-Found Soft Velvet'`);
  await until(page, `${tooltipLines}[0] === '基礎過濾器：獨狼模式 · 寬鬆 · 絲絨'`);
  await page.evaluate(`${fixture("#hoverBox")}.innerHTML = 'Base Filter: NeverSink SC Uber Strict Normal<br><br>Created 256 days ago<br><br>Created 12 days ago'`);
  await until(page, `${tooltipLines}[0] === '基礎過濾器：NeverSink · 普通模式 · 極度嚴格 · 普通'`);
  assert.deepEqual(await page.evaluate(tooltipLines), ["基礎過濾器：NeverSink · 普通模式 · 極度嚴格 · 普通", "256 天前建立", "Created 12 days ago"]);
  assert.deepEqual(await page.evaluate(tierChips), ["地圖（14 階）", "雷鳴湍流輔助", "共融輔助", "晶墜輔助", "物品數量增幅輔助", "貝達特誓約", "戈沃誓約", "克塔什誓約", "利希亞誓約"]);
  assert.equal(await page.evaluate(`${fixture("#baseTest")}.textContent`), "暗殺者護手");
  assert.equal(await page.evaluate(`${fixture("#twOnlyTest")}.textContent`), "隱匿聖甲蟲");
  assert.equal(await page.evaluate(`${fixture("label:nth-of-type(2)")}.textContent`), "魔血");
  assert.equal(await page.evaluate(`${fixture("button")}.title`), "下載");
  await verifyFont("FilterBlade MiSans TC", "深淵綢帶");
  assert.match(await page.evaluate(`getComputedStyle(${fixture("#threadTest")}).fontFamily`), /Microsoft JhengHei/);
  assert.match(await page.evaluate(`${fixture("#effectTest")}.textContent`), /拓印.*恢復/);
  assert.equal(await page.evaluate(`${fixture("input")}.value`), "Normal");
  const reopened = await createPage(`chrome-extension://${id}/popup.html`);
  await until(reopened, "document.documentElement?.lang === 'zh-TW' && document.querySelector('#font')?.value === 'misans'");
  assert.equal(await reopened.evaluate(`document.fonts.load('16px "FilterBlade MiSans TC"', '設定').then(faces => faces.some(face => face.status === 'loaded'))`), true);
  await setFont("system");
  await until(page, `!getComputedStyle(${fixture("#threadTest")}).fontFamily.includes('FilterBlade')`);
  await setLanguage("zh-CN");
  await until(page, `${fixture("#threadTest")}.textContent === '深渊丝线'`);
  await page.evaluate(`${fixture("button")}.firstChild.data = 'Review changes'`);
  await until(page, `${fixture("button")}.textContent === '查看改动'`);

  await setEnabled(false);
  await until(page, `${fixture("button")}.textContent === 'Review changes'`);
  assert.equal(await page.evaluate(`${fixture("input")}.placeholder`), "Search");
  assert.equal(await page.evaluate(`${fixture("#profileSaveStateDateTest")}.textContent`), "230 days ago");
  assert.deepEqual(await page.evaluate(tooltipLines), ["Base Filter: NeverSink SC Uber Strict Normal", "Created 256 days ago", "Created 12 days ago"]);
  assert.equal(await page.evaluate(`${fixture("#extensionSaveDecline")}.textContent`), "No, thanks (3)");
  assert.equal(await page.evaluate(`${fixture("#effectTest")}.innerHTML`), "Creates an imprint of an item for later restoration<br>The imprint can't be applied to Fractured Items");
  assert.equal(await page.evaluate(`${fixture("#threadTest")}.textContent`), "Abyss Thread");
  assert.equal(await page.evaluate("document.documentElement.hasAttribute('data-filterblade-zh-language')"), false);
  await setEnabled(true);
  await until(page, `${fixture("button")}.textContent === '查看改动'`);
  await setFont("pico");
  await until(page, "document.documentElement.dataset.filterbladeZhFont === 'pico'");
  await page.evaluate("history.pushState({}, '', '?game=Poe2')");
  await until(page, `${fixture("#waystoneTest")}.textContent === '引路石（ 15 阶）'`);
  const customRuleLabels = ["#placeholderAxe", "#CheckBoxButtonCompactBtnTest", "#casterHeadingTest",
    "#VisualEditor_EntryStyleNameTest", "#EntrySelectorTest option"];
  const ruleCopy = `[${customRuleLabels.map(selector => `${fixture(selector)}.textContent`).join(", ")}]`;
  const toastCopy = selector => `${fixture(selector)}.dataset.filterbladeZhToast`;
  assert.deepEqual(await page.evaluate(ruleCopy), ["幽魂之斧", "弓类、箭袋及其他 2 类", "施法武器：",
    "主题：自定义", "覆盖：练级稀有防具（及下方所有规则）"]);
  assert.equal(await page.evaluate(`${fixture("#EntrySelectorTest")}.value`), "c21.leveling.rares.armors");
  assert.match(await page.evaluate(toastCopy("#uploadSuccessTest")), /^过滤器上传成功/);
  assert.equal(await page.evaluate(toastCopy("#savingCompleteTest")), "保存完成！");
  assert.equal(await page.evaluate(`${fixture("#savingCompleteTest")}.innerText`), "Saving complete!");
  assert.equal(await page.evaluate(`${fixture("button")}.textContent`), "查看改动");
  assert.equal(await page.evaluate(`${fixture("#poe2GroupTest")}.textContent`), "引路石、石板与玩法钥匙");
  const poe2Effect = fixture("#poe2EffectTest");
  assert.match(await page.evaluate(`${poe2Effect}.textContent`), /符文结界上限\n.*15%/);
  assert.equal(await page.evaluate("document.documentElement.dataset.filterbladeZhFont"), "pico");
  const aliasesFor = query => page.evaluate(`(() => {
    let aliases;
    document.addEventListener("filterblade-zh:search-aliases", event => {
      aliases = JSON.parse(event.detail);
    }, { once: true });
    document.dispatchEvent(new CustomEvent("filterblade-zh:search-query", { detail: ${JSON.stringify(query)} }));
    return aliases.map(alias => alias.name);
  })()`);
  assert.ok((await aliasesFor("換界石（階級 15）")).includes("Waystone (Tier 15)"));
  assert.ok((await aliasesFor("引路石（ 15 阶）")).includes("Waystone (Tier 15)"));
  await setLanguage("zh-TW");
  await until(page, `${fixture("#waystoneTest")}.textContent === '換界石（階級 15）'`);
  assert.deepEqual(await page.evaluate(ruleCopy), ["幽魂之斧", "弓、箭袋及其他 2 類", "施法武器：",
    "主題：自訂", "覆蓋：練級稀有防具（及下方所有規則）"]);
  assert.match(await page.evaluate(toastCopy("#uploadSuccessTest")), /^過濾器上傳成功/);
  assert.equal(await page.evaluate(toastCopy("#savingCompleteTest")), "儲存完成！");
  assert.equal(await page.evaluate(`${fixture("#poe2GroupTest")}.textContent`), "換界石、碑牌與玩法鑰匙");
  assert.match(await page.evaluate(`${poe2Effect}.textContent`), /最大符文保護\n.*15%/);
  await setLanguage("en");
  await until(page, `${fixture("#waystoneTest")}.textContent === 'Waystone (Tier 15)'`);
  assert.match(await page.evaluate(`${poe2Effect}.innerHTML`), /Runic Ward<br>Armour \(Bonded\)/);
  await setLanguage("zh-CN");
  await until(page, `${fixture("#waystoneTest")}.textContent === '引路石（ 15 阶）'`);
  await page.evaluate("history.back()");
  await until(page, `location.search === '?game=Poe1' && ${fixture("#waystoneTest")}.textContent === 'Waystone (Tier 15)'`);
  assert.equal(await page.evaluate(`${fixture("button")}.textContent`), "查看改动");
  assert.equal(await page.evaluate(`${fixture("#poe2GroupTest")}.textContent`), "Waystones, Tablets & Content Keys");
  assert.deepEqual(await aliasesFor("換界石（階級 15）"), []);
  assert.equal(await page.evaluate("document.documentElement.dataset.filterbladeZhFont"), "pico");
  await setFont("system");
  await page.evaluate("document.getElementById('extension-test').remove()");
  console.log("Passed dynamic labels, tooltips, items, editable text, native select values, rule source, toggle and history");

  if (live) {
    const ready = "typeof gFilterBlade !== 'undefined' && gFilterBlade?.isLoaded === true";
    await until(page, ready, 35);
    console.log(await page.evaluate("JSON.stringify({version:gFilterBlade.aversion, game:gFilterBlade.gameType})"));
    await auditEnglish(page, "start");
    const translated = async (scope, snippets) => {
      const fragment = JSON.stringify(scope);
      await until(page, `${JSON.stringify(snippets)}.every(text => [...document.querySelectorAll(${fragment})].some(element => element.textContent.includes(text)))`);
    };
    await translated("[id^=navBarPageLink_]", ["常见问题", "Discord 社区", "个人主页", "反馈问题"]);
    const filterLinks = "#CodeDiv h3:has(a[href='/Profile'])";
    await translated(filterLinks, ["其他玩家的过滤器", "你已同步的过滤器"]);
    assert.equal(await page.evaluate(`document.querySelector(${JSON.stringify(filterLinks)}).querySelector('a').getAttribute('href')`), "/Profile");
    await translated("#homeWelcomeIntroContainer", ["未使用过滤器时", "使用过滤器后", "NeverSink 的基础过滤器可以直接使用", "保存过滤器的入口", "可以按类别编辑颜色、分档、音效"]);
    const warning = "Your browser extension might be causing issues: Failed to fetch";
    const warningToast = "#smallMessageBoxContainer [data-filterblade-zh-toast]";
    await page.evaluate(`displaySmallInfoBox(${JSON.stringify(warning)}, 8000)`);
    await until(page, `document.querySelector('${warningToast}')?.dataset.filterbladeZhToast.includes('请求失败')`);
    assert.equal(await page.evaluate(`document.querySelector('${warningToast}').innerText.trim()`), warning);
    await page.evaluate(`displaySmallInfoBox(${JSON.stringify(warning)}, 8000)`);
    await until(page, `document.querySelector('${warningToast}')?.dataset.filterbladeZhToast.includes('×2')`);
    assert.equal(await page.evaluate(`document.querySelectorAll('${warningToast}').length`), 1);
    await page.evaluate(`document.querySelector('${warningToast}').click()`);

    const modal = ".ModalBox_Content";
    for (const [button, texts] of [
      ["Wizard", ["仅影响剧情区域。", "仅影响终局区域。", "按流派和交易需求调整掉落筛选。", "配置可以相同或不同。"]],
      ["Strictness", ["每提高一档", "随时调整严格度", "适合新手和赛季开荒", "最高严格度", "装备基底"]],
      ["BaseFilter", ["根据你游玩的模式", "按普通模式的当前行情", "按专家模式的当前行情", "沿用最近一次手动", "专为无情模式"]],
      ["Styles", ["样式：过滤器外观", "裂界者", "无尽之衣", "魔兽风", "NeverSink 过滤器的经典外观", "音效：掉落提示", "默认音效", "自定义音效", "游戏默认音效"]],
    ]) {
      await page.evaluate(`document.getElementById('startBigBtn_${button}').click()`);
      if (process.argv.includes("--inspect")) console.log(`${button}: ` + await page.evaluate(`document.querySelector('${modal}')?.innerText`));
      await translated(modal, texts);
      if (button === "Wizard") {
        for (const [mode, preset, title, extra] of [
          ["剧情", "Spells&Minions", "自动调整：剧情", ["商店用稀有装备：42–68 级", "严格隐藏未选装备"]],
          ["终局", "Bow Ranger", "自动调整：终局", ["调整制作基底", "仅保留顶级物品"]],
        ]) {
          if (mode === "终局") await page.evaluate("document.querySelector('#startBigBtn_Wizard').click()");
          await page.evaluate(`[...document.querySelectorAll('.ModalBox_Content button')].find(button => button.firstChild.data === '${mode}').click()`);
          await translated(modal, [title, "爪与匕首", "弓箭游侠", "剑盾流派", "双手斧／锤", "火系圣堂武僧", "法术与召唤"]);
          await page.evaluate(`document.getElementById('${preset}').click()`);
          await translated(modal, ["战杖", "双手锤", "细剑", "符文匕首", "闪避／能量护盾", ...extra]);
          await page.evaluate("hideModalBox_Force()");
        }
      }
      if (button === "Strictness") {
        await page.evaluate("[...document.querySelectorAll('.ModalBox_Content button')].find(button => button.textContent === '对比各档严格度').click()");
        await translated(".ModalBox_Content table", ["物品名称", "顶级通货第 1 档", "练级通货第 3 档（前期）", "传奇物品第 1 档", "地图碎片第 2B 档", "稀有戒指／项链第 2 档"]);
        await auditEnglish(page, "compare strictness", ".ModalBox_Content table");
        await page.evaluate("hideModalBox_Force(); document.getElementById('startBigBtn_Strictness').click()");
        await translated(modal, ["高级模式"]);
        await page.evaluate("[...document.querySelectorAll('.ModalBox_Content button')].find(button => button.textContent === '高级模式').click()");
        await translated(modal, ["超级严格", "终极严格", "巅峰严格", "分类严格度覆盖", "商店配方与连孔装备", "常规稀有装备", "隐匿稀有装备", "制作基底", "带记忆丝缕的装备", "破裂与追忆装备", "特殊装备", "练级掉落", "圣甲虫与碎片"]);
      }
      await page.evaluate("hideModalBox_Force()");
    }
    console.log("Verified screenshot fixes in sidebar, saved-filter links, homepage copy, and all four homepage dialogs");
    // The site's compiler rewrites line caches and prepends a comment marker on
    // repeated calls. Restore those fields so both runs use the same input.
    const compile = `(() => {
      const filter = gFilterBlade.filterData;
      const original = filter.filterEntries.flatMap(entry => entry.lineList.map(line =>
        [line, { comme: line.comme, rebuiltLine: line.rebuiltLine, param: line.param }]
      ));
      try { return filter.compileFullText(); }
      finally { for (const [line, fields] of original) Object.assign(line, fields); }
    })()`;
    const chinese = await page.evaluate(compile);
    assert.ok(typeof chinese === "string" && chinese.length > 10000);
    await setEnabled(false);
    await until(page, "document.querySelector('#startBigBtn_Customizer').textContent.includes('Customize')");
    await translated("#homeWelcomeIntroContainer", ["The base NeverSink filter is already solid."]);
    const english = await page.evaluate(compile);
    assert.ok(Buffer.from(chinese, "utf8").equals(Buffer.from(english, "utf8")),
      `Filter bytes changed (${Buffer.byteLength(chinese)} vs ${Buffer.byteLength(english)})`);
    await setLanguage("zh-TW");
    await until(page, "document.querySelector('#startBigBtn_Customizer').textContent.includes('自訂')");
    assert.equal(await page.evaluate(compile), english, "Traditional Chinese changed the filter output");
    await setEnabled(true);
    await until(page, "document.querySelector('#startBigBtn_Customizer').textContent.includes('自定义')");
    console.log(`FilterBlade generated identical filter bytes with translation on/off (${Buffer.byteLength(chinese)} bytes)`);

    await page.evaluate("gFilterBlade.screenSelector.selectDiv('overview')");
    await translated("#StyleSummaryDiv .SSItemTitle", ["稀有通货", "中档通货", "练级通货", "顶级掉落", "金币", "黑影巫会赛季"]);
    await translated("#StyleSummaryDiv .SSItemDescription", ["混沌石或神圣石结算", "成批出售", "仅适用于 68 级以下区域", "大型红色星标", "走过时会自动拾取", "柳条人的内脏"]);
    await translated("#StyleSummaryDiv .VisualUtilityItemLabel", ["深渊丝线", "巫会女王之冠", "诅咒宝宝"]);
    await setLanguage("zh-TW");
    await translated("#StyleSummaryDiv .VisualUtilityItemLabel", ["深淵綢帶", "巫會之后冠", "詛咒魔偶"]);
    await translated("#StyleSummaryDiv .SSItemTitle", ["巫影密會賽季"]);
    await setLanguage("zh-CN");
    await translated("#StyleSummaryDiv .VisualUtilityItemLabel", ["深渊丝线", "巫会女王之冠", "诅咒宝宝"]);
    const orbHover = "[...document.querySelectorAll('#StyleSummaryDiv .VisualUtilityItemLabel')].find(label => label.textContent.trim() === '神圣石').closest('.VisualItem_OuterContainer').querySelector('.VisualUtilityItemHoverDiv')";
    await until(page, `(${orbHover})?.querySelector('div:first-child > .VisualUtilityItemHoverBoxLabel')?.textContent === '神圣石'`);
    const orbText = await page.evaluate(`(${orbHover}).textContent`);
    const chaos = "[...document.querySelectorAll('#StyleSummaryDiv .VisualUtilityItemLabel')].find(label => label.textContent.trim() === '混沌石').closest('.VisualItem_OuterContainer').querySelector('.VisualUtilityItemHoverDiv')";
    await until(page, `(${chaos})?.textContent.includes('重铸一件稀有物品，生成新的随机词缀。')`);
    for (const text of ["随机重置物品上随机词缀的数值", "音效：", "点击物品试听掉落音效", "小地图图标：", "大型红色星形", "掉落光柱：", "顶级通货第 1 档"]) {
      assert.ok(orbText.includes(text), `Missing ${text} in ${orbText.slice(0, 650)}`);
    }
    const soundLayout = await page.evaluate(`(() => {
      const hover = ${orbHover};
      const copy = hover.cloneNode(true);
      copy.removeAttribute('id');
      Object.assign(copy.style, { display: 'block', width: '220px', minWidth: '0' });
      document.body.append(copy);
      const hint = copy.querySelector('.VisualUtilityItemHoverBoxLabelBlue + .VisualItem_HoverBox_MainText');
      const number = hint.previousElementSibling;
      const range = document.createRange();
      range.selectNodeContents(hint.firstChild);
      const result = {
        lines: range.getClientRects().length,
        startsNewLine: range.getBoundingClientRect().top >= number.getBoundingClientRect().bottom - 2,
        display: getComputedStyle(hint).display,
      };
      copy.remove();
      return result;
    })()`);
    assert.deepEqual(soundLayout, { lines: 1, startsNewLine: true, display: "block" });
    console.log("Verified live PoE1 overview, 3.30 item names and Divine Orb hover details");
    await auditEnglish(page, "overview", "#StyleSummaryDiv");

    await page.evaluate("gFilterBlade.screenSelector.selectDiv('customize')");
    await until(page, "document.body.innerText.includes('通货') && document.body.innerText.includes('终局')", 25);
    for (const section of ["通货", "常见通货"]) {
      const title = `[...document.querySelectorAll('#visualOuterDiv .AccordionLabel')].find(label => label.textContent.trim() === '${section}')`;
      await until(page, `Boolean(${title})`);
      await page.evaluate(`${title}.click()`);
    }
    await translated(".StackedCurrencySelectionButtonContainer button", ["默认", "自定义分档", "按单件分档"]);
    const divineChip = ".VisualControlSortableList [data-sortlistelevalue='Divine Orb']";
    const sTierHeader = "[...document.querySelectorAll('#visualOuterDiv [id^=VisualDivEntryTitle]')].find(label => label.textContent.trim() === 'S 档')";
    await until(page, `Boolean(${sTierHeader})`);
    if (!await page.evaluate(`!!document.querySelector(${JSON.stringify(divineChip)})?.getClientRects().length`)) {
      await page.evaluate(`${sTierHeader}.click()`);
    }
    await translated(".VisualControlSortableList [data-sortlistelevalue] > div > label", ["白化的羽毛", "神圣石", "觉醒者之石", "失稳灵核"]);
    assert.equal(await page.evaluate(`document.querySelector(${JSON.stringify(divineChip)}).dataset.sortlistelevalue`), "Divine Orb");
    assert.ok(await page.evaluate(`document.querySelector(${JSON.stringify(divineChip)}).getClientRects().length > 0`));
    const base = "[...document.querySelectorAll('.VC_SortableListTextInput')].find(input => input.getClientRects().length && input.placeholder === '输入中英文基底名称')";
    await until(page, `Boolean(${base})`);
    await page.send("Page.bringToFront");
    await page.evaluate(`${base}.dispatchEvent(new FocusEvent('focus'))`);
    const orb = `${base}.list.querySelector('option[value="Sacred Orb"]')`;
    await until(page, `${orb}?.label === '崇神石'`);
    assert.equal(await page.evaluate(`${orb}.value`), "Sacred Orb");
    assert.equal(await page.evaluate(`(() => {
      const input = ${base};
      input.value = '神聖石';
      const received = [];
      const onKey = () => received.push(input.value);
      input.addEventListener('keyup', onKey);
      input.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', isComposing: true, bubbles: true}));
      input.dispatchEvent(new KeyboardEvent('keyup', {key: 'Enter', keyCode: 13, bubbles: true}));
      input.removeEventListener('keyup', onKey);
      return received.length === 0 && input.value === '神聖石';
    })()`), true);
    for (const [name, keyboard] of [["崇神石", false], ["聖玉", true], ["sacred orb", false]]) {
      const submitted = await page.evaluate(`(() => {
        const input = ${base};
        const button = input.closest('.VisualControlSortableListAddItemContainer').querySelector('.VC_SortableListAddButton');
        const target = ${keyboard} ? input : button;
        const type = ${keyboard} ? 'keyup' : 'click';
        let value;
        target.addEventListener(type, event => {
          value = input.value;
          event.stopImmediatePropagation();
        }, {capture: true, once: true});
        input.value = ${JSON.stringify(name)};
        const event = ${keyboard} ? new KeyboardEvent(type, {key: 'Enter', keyCode: 13, bubbles: true}) : new MouseEvent(type, {bubbles: true});
        target.dispatchEvent(event);
        return value;
      })()`);
      assert.equal(submitted, "Sacred Orb");
    }
    await setLanguage("zh-TW");
    const visible = "[...document.querySelectorAll('.VC_SortableListTextInput')].find(input => input.getClientRects().length && input.placeholder === '輸入中英文基底名稱')";
    await until(page, `${visible}?.list.querySelector('option[value="Sacred Orb"]')?.label === '聖玉'`);
    await setLanguage("en");
    await until(page, "[...document.querySelectorAll('.VC_SortableListTextInput')].find(input => input.getClientRects().length && input.placeholder === 'Enter BaseType')?.list.querySelector('option[value=\"Divine Orb\"]')?.hasAttribute('label') === false");
    await setLanguage("zh-CN");
    await auditEnglish(page, "currency tiers", "#visualOuterDiv");
    for (const section of ["剧情特殊规则", "剧情专用：常规通货"]) {
      const title = `[...document.querySelectorAll('#visualOuterDiv .AccordionLabel')].find(label => label.textContent.trim() === '${section}')`;
      await until(page, `Boolean(${title})`);
      await page.evaluate(`${title}.click()`);
    }
    await translated("#visualOuterDiv [id^=VisualDivEntryTitle]", ["剧情：蜕变石与改造石（第 1–3 章）", "剧情：精华", "剧情：知识卷轴"]);
    const ruleTitles = "#visualOuterDiv [id^=VisualDivEntryTitle]";
    for (const [section, rules] of [
      ["堆叠通货", []],
      ["堆叠补给：蜕变石、护甲片等", ["较高优先级补给", "较低优先级补给"].flatMap(group => [10, 5, 3].map(size => `${group}：至少 ${size} 个`))],
      ["堆叠补给：知识卷轴和传送卷轴", ["传送卷轴", "知识卷轴"].flatMap(group => [10, 5, 3].map(size => `${group}：至少 ${size} 个`))],
      ["剧情特殊规则", []],
      ["剧情专用：堆叠掉落", ["成堆改造石等", "成堆蜕变石与改造石", "成堆杂项通货", "成堆增幅石", "成堆传送卷轴", "成堆知识卷轴"]],
      ["掘狱化石与共振器", ["其他化石"]],
    ]) {
      const title = `[...document.querySelectorAll('#visualOuterDiv .AccordionLabel')].find(label => label.textContent.trim() === '${section}')`;
      await until(page, `Boolean(${title})`);
      await page.evaluate(`${title}.click()`);
      if (rules.length) await translated(ruleTitles, rules);
    }
    console.log("Verified bilingual basetype suggestions and submission, stacked rules and empty fossil tiers");
    async function openSection(section) {
      const title = `[...document.querySelectorAll('#visualOuterDiv .AccordionLabel')].find(label => label.textContent.trim() === ${JSON.stringify(section)})`;
      await until(page, `Boolean(${title})`);
      await page.evaluate(`${title}.click()`);
    }
    async function openRule(name) {
      const title = `[...document.querySelectorAll('${ruleTitles}')].find(label => label.getClientRects().length && label.textContent.trim() === ${JSON.stringify(name)})`;
      await until(page, `Boolean(${title})`);
      await page.evaluate(`${title}.click()`);
    }
    await openSection("菌潮精华油");
    await translated(ruleTitles, ["其他精华油"]);
    const oilTier = `[...document.querySelectorAll('${ruleTitles}')].find(label => label.getClientRects().length && label.textContent.trim() === 'S 档')`;
    await until(page, `Boolean(${oilTier})`);
    await page.evaluate(`${oilTier}.click()`);
    const sliderTitles = "#visualOuterDiv .operatorSliderTitle";
    const sliderOptions = "[...document.querySelectorAll('#visualOuterDiv select.OperatorSliderDropDown')].filter(el => el.getClientRects().length)";
    const stackSizeSelect = `${sliderOptions}[0]`;
    const values = ["<", ">", "<=", ">=", "any", "=", "range"];
    async function checkOperators(labels) {
      const options = values.map((value, i) => [value, labels[i]]);
      assert.deepEqual(await page.evaluate(`${sliderOptions}.map(el => [...el.options].map(option => [option.value, option.text]))`), [options, options]);
    }
    async function chooseOperator(value) {
      await page.evaluate(`(() => {
        const select = ${stackSizeSelect};
        select.value = ${JSON.stringify(value)};
        select.dispatchEvent(new Event('change', {bubbles: true}));
      })()`);
    }
    await translated(sliderTitles, ["• 堆叠数量：", "• 区域等级："]);
    await checkOperators(["< 小于", "> 大于", "<= 至多", ">= 至少", "不限", "= 等于", "范围"]);
    await chooseOperator(">=");
    await until(page, `!${stackSizeSelect}.nextElementSibling.classList.contains('disabledElement')`);
    await setLanguage("zh-TW");
    await translated(sliderTitles, ["• 堆疊數量：", "• 區域等級："]);
    await checkOperators(["< 小於", "> 大於", "<= 至多", ">= 至少", "不限", "= 等於", "範圍"]);
    assert.equal(await page.evaluate(`${stackSizeSelect}.value`), ">=");
    await setLanguage("en");
    await translated(sliderTitles, ["• StackSize:", "• AreaLevel:"]);
    await checkOperators(["< lower than", "> higher than", "<= at most", ">= at least", "any", "= equal to", "range"]);
    assert.equal(await page.evaluate(`${stackSizeSelect}.value`), ">=");
    await chooseOperator("any");
    await until(page, `${stackSizeSelect}.nextElementSibling.classList.contains('disabledElement')`);
    await setLanguage("zh-CN");
    for (const [section, rules] of [
      ["夺宝奇兵：赏金猎人印记", ["其他赏金猎人印记"]],
      ["精华", ["D+E 档", "其他精华"]],
      ["其他特殊通货", []],
      ["按类型高亮精华", ["按类型高亮精华"]],
      ["传奇物品", ["B+C 档", "D 档：赛季初期传奇", "D 档：低价值及不直接掉落的传奇", "D 档：低价值传奇", "价值差异较大：珠宝", "价值差异较大：高价值共用基底", "价值差异较大：共用基底", "价值差异较大：首领掉落"]],
    ]) {
      await openSection(section);
      if (rules.length) await translated(ruleTitles, rules);
    }
    await setLanguage("zh-TW");
    await translated(ruleTitles, ["B+C 檔", "D 檔：賽季初期傳奇", "價值差異較大：首領掉落"]);
    await openSection("劫盜：盜賊之印");
    await translated(ruleTitles, ["其他盜賊之印"]);
    await setLanguage("zh-CN");
    console.log("Verified localized rule labels and operator dropdown display, selection and restoration");
    await openSection("命运卡");
    await openSection("分档列表");
    await translated(ruleTitles, ["C+D 档（通货奖励）", "E 档（通货奖励）", "X 档：新增或尚未分档的命运卡"]);
    await openSection("特殊：堆叠命运卡");
    await translated(ruleTitles, ["高档堆叠命运卡", "低档堆叠命运卡"]);
    await translated("#visualOuterDiv", ["此处添加的命运卡成堆掉落时会更醒目。", "高亮成堆掉落的 C 档及以下命运卡。"]);
    const customizerItems = "#visualOuterDiv .VisualUtilityItemLabel";
    await translated(customizerItems, ["赌徒"]);
    await setLanguage("zh-TW");
    await translated(customizerItems, ["賭徒"]);
    await translated(ruleTitles, ["高檔堆疊命運卡"]);
    await setLanguage("en");
    await translated(customizerItems, ["Gambler"]);
    await setLanguage("zh-CN");
    for (const [section, rules, notes] of [
      ["联盟专属物品与词缀", [], []],
      ["特殊孕育赠礼规则", ["物品等级 84 的高价孕育赠礼", "练级用高价孕育赠礼"], []],
      ["杂项", [], []],
      ["添加额外的显示／隐藏规则", [], ["设置不当可能误隐藏贵重物品"]],
      ["添加按基底筛选的规则", ["未命名的自定义规则"], ["在此让指定基底显示得更醒目。"]],
      ["添加按物品类别筛选的规则", ["未命名的自定义规则"], ["在此让指定物品类别显示得更醒目。"]],
      ["添加按防御类型筛选的规则", ["未命名的自定义规则"], []],
      ["技能宝石", [], []],
      ["改造宝石与特殊情况", ["改造宝石", "卓越宝石：腐化结果不佳", "卓越宝石：已升级", "卓越宝石：带品质"], []],
      ["高价值、高等级或高品质宝石", [
        "品质 23%", "等级 21", "品质 23%，等级 21（不限种类）", "品质 23%，等级 20", "品质 20%，等级 21",
        "品质 20%，等级 20，未腐化", "品质 20%，未腐化", "品质 20%+，仅限指定瓦尔宝石", "品质 23%（其余宝石）",
      ], ["这些规则依据市场行情生成。"]],
      ["按宝石等级筛选", ["等级 21+ 的宝石", "等级 20", "等级 18–19", "等级 2–17", "已升级的低等级上限宝石"], ["这些规则的优先级均低于上方各组规则。"]],
      ["剧情宝石", ["第 1 章：初始宝石（绝望岩滩）"], []],
      ["瓦尔宝石与普通宝石", ["外观规则：瓦尔宝石", "瓦尔宝石", "终局：其余宝石", "未命名的自定义规则"], []],
    ]) {
      await openSection(section);
      if (rules.length) await translated(ruleTitles, rules);
      if (notes.length) await translated("#visualOuterDiv", notes);
      if (section === "添加按基底筛选的规则") {
        await openRule("未命名的自定义规则");
        await translated("#visualOuterDiv .VC_CombiBoxColorPickerLabel", ["文字", "边框", "背景"]);
        await translated("#visualOuterDiv button", ["复制", "粘贴", "更多"]);
        await translated("#visualOuterDiv", ["规则已停用。", "选择一个基底即可启用！"]);
        await page.evaluate(`[...document.querySelectorAll('#visualOuterDiv button')].find(e => e.getClientRects().length && e.textContent.trim() === '更多').click()`);
        const priority = "#visualOuterDiv select[id^=EntrySelector]";
        await translated(`${priority} option`, ["覆盖：所有规则", "覆盖：优质隐匿词缀与高价已鉴定词缀组合", "覆盖：终局稀有物品外观", "覆盖隐藏层：所有终局", "覆盖：所有练级规则", "覆盖隐藏层：隐藏所有已知但未分档的物品"]);
        assert.deepEqual(await page.evaluate(`[...document.querySelector('${priority}').options].filter(e => !e.disabled).map(e => e.value)`), [
          "c0.alpha", "c1.idmod.all", "c4.rare.decorator.all", "c6.hidelayer.endgame", "c11.leveling.all", "c12.hide.all", "more",
        ]);
        await translated("#visualOuterDiv", ["控制它相对于其他规则的优先级", "请参阅常见问题"]);
      }
      if (section === "改造宝石与特殊情况") {
        await openRule("卓越宝石：腐化结果不佳");
        await translated("#visualOuterDiv button", ["未腐化", "不限"]);
      }
      if (section === "添加按物品类别筛选的规则") {
        await openRule("未命名的自定义规则");
        await translated("#visualOuterDiv", ["选择一个物品类别即可启用！"]);
        const classes = "#visualOuterDiv .CheckBoxButtons button[id^=VisualControlCheckboxButton]";
        await translated(classes, ["受诅咒的达克特", "单手斧", "符文匕首", "复合药剂", "赏金猎人披风", "圣洁遗物", "咒符", "雾隐物品", "海图"]);
        assert.equal(await page.evaluate(`[...document.querySelectorAll('${classes}')].every(button => !/[A-Za-z]/.test(button.textContent))`), true);
      }
      if (section === "添加按防御类型筛选的规则") {
        await openRule("未命名的自定义规则");
        await translated("#visualOuterDiv .CheckBoxButtons", ["靴子", "手套", "头盔", "能量护盾 / 闪避", "闪避 / 护甲", "护甲 / 能量护盾"]);
      }
    }
    await setLanguage("zh-TW");
    await openSection("高價值、高等級或高品質寶石");
    await translated(ruleTitles, ["品質 20%，等級 20，未汙染", "品質 23%（其餘寶石）"]);
    assert.equal(await page.evaluate(compile), english, "Expanded and translated card and gem rules changed filter output");
    await setLanguage("zh-CN");
    console.log("Verified card, miscellaneous and gem rule labels and help text, localized preview aliases and unchanged filter output");
    for (const [section, rules] of [
      ["特殊传奇物品规则", []],
      ["特殊：连接与插槽", ["6 连传奇物品", "5 连传奇物品", "6 插槽传奇物品", "冈姆的壮志", "传奇例外：超高品质"]],
      ["特殊：赝品传奇物品", ["S 档", "A 档", "共用基底的传奇物品"]],
      ["特殊：秽生传奇物品", ["S 档", "A 档", "共用基底的传奇物品"]],
      ["特殊：深渊插槽", ["幽冥灵王（4 个深渊插槽）", "泯光寿衣（3 个深渊插槽）", "深渊传奇物品（2 个深渊插槽）"]],
      ["特殊：势力与追忆", ["理性主义珠宝", "追忆传奇物品", "双诅咒的隐逝", "塑星者与裂空者"]],
      ["特殊：已腐化传奇物品", ["双腐化传奇物品", "腐化获得的传奇珠宝", "带腐化固定词缀的传奇物品"]],
      ["其他特殊情况", ["瓦尔化身碎片与巅峰首领护身符碎片", "用于兑换满溢之甲的戒指", "高物品等级的雷霆圣杖", "带熔炉天赋树的传奇物品"]],
    ]) {
      await openSection(section);
      if (rules.length) await translated(ruleTitles, rules);
      if (section === "特殊：连接与插槽" || section === "特殊：已腐化传奇物品") {
        await translated(customizerItems, ["示例物品"]);
      }
      if (section === "特殊：深渊插槽") {
        await openRule("幽冥灵王（4 个深渊插槽）");
        await translated("#visualOuterDiv", ["幽冥灵王固定拥有 4 个深渊插槽", "插槽总数"]);
        await translated("#visualOuterDiv button", ["任意"]);
      }
      if (section === "特殊：势力与追忆") {
        await openRule("理性主义珠宝");
        await translated("#visualOuterDiv", ["理性主义带有追忆词缀", "所有装备类别及珠宝"]);
        await openRule("追忆传奇物品");
        await translated("#visualOuterDiv", ["罪恶之环", "悔恨之环", "无常法袍：智者之袍", "裁决面罩：行政者战冠", "内布利斯：虚影短杖", "暴君之握：军团手套", "所有装备"]);
        await openRule("塑星者与裂空者");
        await translated("#visualOuterDiv", ["回声锻炉", "可在此规则中添加基底", "塑界之印", "灵魂飞升", "塑界之触", "虚空行者", "至日不眠", "创造回声", "时光浪潮", "熵能毁灭", "巨岩指套", "破灭之希", "低伏暗光：狂风法杖"]);
      }
      if (section === "特殊：已腐化传奇物品") {
        await openRule("带腐化固定词缀的传奇物品");
        const compact = "#visualOuterDiv [id^=CheckBoxButtonCompactBtn]";
        await translated(compact, ["饰品、靴子、手套、头盔、箭袋、盾牌"]);
        await translated("#visualOuterDiv", ["接受任意基底"]);
        await page.evaluate(`document.querySelector('${compact}').click()`);
        await translated("#visualOuterDiv .CheckBoxButtons .dividerLineText", ["单手近战武器：", "双手近战武器：", "施法与远程武器：", "护甲：", "饰品："]);
      }
    }
    await setLanguage("zh-TW");
    await translated(ruleTitles, ["用於兌換智者織衫的戒指"]);
    await openSection("特殊：深淵插槽");
    await translated(ruleTitles, ["憤靈郡主（4 個深淵插槽）", "晦暗的屍布（3 個深淵插槽）"]);
    assert.equal(await page.evaluate(compile), english, "Translated custom editor and unique rules changed filter output");
    await setLanguage("zh-CN");
    console.log("Verified saved-filter tips, custom editor controls, priority IDs and special unique titles in both locales");
    for (const [locale, sections, idols] of [
      ["zh-CN", [
        ["可选过滤器模块", ["幻化武器：默认模式", "远程之幻化武器", "幻化武器：搭配塔温的披风", "远程之幻化武器：搭配塔温的披风", ...[5000, 2500, 1250].map(value => `传奇物品（每格至少 ${value} 奇术之尘）`)], ["装备塔温的披风或使用改造技能宝石时", "每占一格能分解出的奇术之尘"]],
        ["杂项物品", []],
        ["未分档物品", ["未分档物品"], ["过滤器可能已过期或存在问题"]],
        ["银币", ["试炼用银币"]],
        ["费西亚的遗产：雕像", ["普通雕像"]],
        ["其他通货", ["其他通货", "未分档通货 B 组", "卷轴碎片"]],
        ["任务物品及类似物品", ["异界图鉴虚空石", "其他任务物品", "贤主之邀（任务专用）", "迷宫物品（钥匙和饰品）", "穿越：通路灵石", "赏金目标"]],
      ], ["小型雕像", "卡马萨雕像", "图腾雕像", "权贵雕像", "埋葬雕像", "征服者雕像"]],
      ["zh-TW", [
        ["可選過濾器模塊", ["幻化武器：默認模式", "幻化武器．遠程", "幻化武器：搭配陶米兒艾斯理之袍", "幻化武器．遠程：搭配陶米兒艾斯理之袍", ...[5000, 2500, 1250].map(value => `傳奇物品（每格至少 ${value} 奇術魔塵）`)], ["裝備陶米兒艾斯理之袍或使用變異技能寶石時", "每占一格能分解出的奇術魔塵"]],
        ["雜項物品", []],
        ["未分檔物品", ["未分檔物品"], ["過濾器可能已過期或存在問題"]],
        ["銀幣", ["試煉用銀幣"]],
        ["費西亞的遺產：魔偶", ["普通魔偶"]],
        ["其他通貨", ["其他通貨", "未分檔通貨 B 組", "卷軸碎片"]],
        ["任務物品及類似物品", ["輿圖虛空石", "其他任務物品", "釋界之邀（任務專用）", "迷宮物品（鑰匙和飾品）", "穿越：連通之石", "劫盜目標"]],
      ], ["次要魔偶", "卡瑪薩魔偶", "圖騰魔偶", "高貴魔偶", "埋葬魔偶", "征服者魔偶"]],
    ]) {
      await setLanguage(locale);
      for (const [section, rules, notes] of sections) {
        await openSection(section);
        if (rules.length) await translated(ruleTitles, rules);
        if (notes) await translated("#visualOuterDiv", notes);
        if (section.startsWith(locale === "zh-CN" ? "费西亚" : "費西亞")) {
          const dimensions = ["1×1", "1×2", "1×3", "2×1", "3×1", "2×2"];
          await translated(ruleTitles, idols.flatMap((name, i) => ["稀有", "魔法"].map(rarity => `${rarity}${name}（${dimensions[i]}）`)));
        }
      }
      await translated(customizerItems, [locale === "zh-CN" ? "贤主之邀" : "釋界之邀"]);
      const simplified = locale === "zh-CN";
      await openSection(simplified ? "未分档物品" : "未分檔物品");
      await translated(ruleTitles, simplified
        ? ["制作区域掉落的物品", ...["小件（2×2）", "小件（1×3）", "中件", "大件"].map(size => `旧版终局三色连孔幻色石配方：${size}`)]
        : ["製作區域掉落的物品", ...["小件（2×2）", "小件（1×3）", "中件", "大件"].map(size => `舊版終局三色連孔幻色石配方：${size}`)]);
      await translated("#visualOuterDiv", [simplified ? "魔物园或蓝晶矿坑" : "獸園或碧藍礦坑"]);
      await openSection(simplified ? "已鉴定词缀过滤" : "已鑑定詞綴過濾");
      await translated("#visualOuterDiv", [simplified ? "已鉴定物品的随机词缀" : "已鑑定物品的隨機詞綴"]);
      for (const [section, titles] of simplified ? [
        ["攻击武器", ["物理武器（第 1 组）", "物理武器（第 2 组）", "元素武器（第 1 组）", "元素武器（第 2 组）"]],
        ["施法武器", ["火焰施法武器", "冰霜施法武器", "闪电施法武器", "混沌施法武器", "物理施法武器", "乱剑穿心用匕首", "法术节魔用武器", "召唤生物法杖"]],
        ["宝石相关武器", ["带宝石词缀的弓", "带宝石词缀的施法武器", "带宝石词缀的长杖"]],
        ["箭袋", ["击中伤害箭袋", "持续伤害箭袋"]],
        ["鞋、手套、头盔", ["生命词缀鞋", "生命词缀手套", "生命词缀头盔", "能量护盾词缀鞋", "能量护盾词缀手套", "能量护盾词缀头盔"]],
        ["胸甲", ["生命词缀胸甲", "能量护盾词缀胸甲", "防御词缀胸甲", "防御与生命词缀胸甲"]],
      ] : [
        ["攻擊武器", ["物理武器（第 1 組）", "物理武器（第 2 組）", "元素武器（第 1 組）", "元素武器（第 2 組）"]],
        ["施法武器", ["火焰施法武器", "冰霜施法武器", "閃電施法武器", "混沌施法武器", "物理施法武器", "劍刃爆破用匕首", "法術回音用武器", "召喚物法杖"]],
        ["寶石相關武器", ["帶寶石詞綴的弓", "帶寶石詞綴的施法武器", "帶寶石詞綴的長杖"]],
        ["箭袋", ["擊中傷害箭袋", "持續傷害箭袋"]],
        ["鞋、手套、頭盔", ["生命詞綴鞋", "生命詞綴手套", "生命詞綴頭盔", "能量護盾詞綴鞋", "能量護盾詞綴手套", "能量護盾詞綴頭盔"]],
        ["胸甲", ["生命詞綴胸甲", "能量護盾詞綴胸甲", "防禦詞綴胸甲", "防禦與生命詞綴胸甲"]],
      ]) {
        await openSection(section);
        await translated(ruleTitles, titles);
      }
      for (const [section, title, help] of simplified ? [
        ["盾牌", "法术伤害词缀盾牌"],
        ["饰品", "持续伤害施法项链：2 条核心词缀", "核心词缀是价值较高的单条词缀"],
        ["珠宝", "法术暴击词缀珠宝"],
        ["深渊珠宝", "混合词缀"],
        ["带腐化固定词缀的物品", "腐化箭袋（持续伤害组合）", "击中时施加诅咒"],
        ["药剂与酊剂", "魔法酊剂：2 条匹配词缀"],
        ["未腐化的单条高价值词缀", "带「无情的」和「独裁者的」词缀的物理武器"],
        ["多条优质词缀组合", "小件护具"],
      ] : [
        ["盾", "法術傷害詞綴盾牌"],
        ["飾品", "持續傷害施法項鍊：2 條核心詞綴", "核心詞綴是價值較高的單條詞綴"],
        ["珠寶", "法術暴擊詞綴珠寶"],
        ["深淵珠寶", "混合詞綴"],
        ["帶汙染固定詞綴的物品", "汙染箭袋（持續傷害組合）", "擊中時施加詛咒"],
        ["藥劑與萃取物", "魔法萃取物：2 條匹配詞綴"],
        ["未汙染的單條高價值詞綴", "帶「無情的」和「獨裁者的」詞綴的物理武器"],
        ["多條優質詞綴組合", "小件護具"],
      ]) {
        await openSection(section);
        await translated(ruleTitles, [title]);
        if (help) await translated("#visualOuterDiv", [help]);
      }
    }
    assert.equal(await page.evaluate(compile), english, "Localized optional and miscellaneous rules changed filter output");
    const stageCustomizerAudit = () => page.evaluate(`(() => {
      const audit = document.createElement("section");
      audit.id = "customizer-text-audit";
      audit.hidden = true;
      const append = (source, entryId) => {
        if (typeof source !== "string" || !/[a-z]{2,}/i.test(source)) return;
        const label = document.createElement("label");
        if (entryId != null) label.id = "VisualDivEntryTitleAudit" + entryId;
        label.textContent = source;
        label.dataset.sourceText = source.trim();
        audit.append(label);
      };
      for (const element of Object.values(gFilterBlade.customizeTree.childIdRegister)) {
        append(element.textElement?.text);
        append(element.text, element.classes?.trim() === "CustomizeTitle" ? element.id : undefined);
        append(element.title);
        for (const markup of [element.description, element.fullDescriptionBoxContent]) {
          if (typeof markup !== "string") continue;
          const template = document.createElement("template");
          template.innerHTML = markup;
          const walker = document.createTreeWalker(template.content, NodeFilter.SHOW_TEXT);
          for (let node = walker.nextNode(); node; node = walker.nextNode()) append(node.data);
        }
      }
      document.body.append(audit);
    })()`);
    const readCustomizerAudit = () => page.evaluate(`(() => {
      const labels = [...document.querySelectorAll("#customizer-text-audit > label")];
      const missing = labels.filter(label => !/[\\u3400-\\u9fff]/.test(label.textContent));
      return {count: labels.length, missing: [...new Set(missing.map(label => label.dataset.sourceText))]};
    })()`);
    await stageCustomizerAudit();
    for (const locale of ["zh-CN", "zh-TW"]) {
      await setLanguage(locale);
      const isTraditional = locale === "zh-TW";
      await translated("#customizer-text-audit > label", [
        isTraditional ? "生靈之力堆疊：S 檔" : "命能堆叠：S 档",
        isTraditional ? "1 檔：物品等級 84+，12 個天賦點" : "1 档：物品等级 84+，12 个天赋点",
        "幻色石",
      ]);
      const audit = await readCustomizerAudit();
      assert.ok(audit.count >= 1000, "Customizer audit did not load the expected rules and descriptions");
      assert.deepEqual(audit.missing, [], `Untranslated Customizer text in ${locale}`);
      console.log(`Verified ${audit.count} Customizer titles and description fragments in ${locale}`);
    }
    await page.evaluate("document.getElementById('customizer-text-audit').remove()");
    await setLanguage("zh-CN");
    console.log("Verified optional modules, idol tiers and identified mod rules in both locales");
    await openSection("终局：特殊基底与制作");
    await openSection("特殊基底");
    const matrix = "table[id^=BTM_itemTable_]";
    const matrixSelect = ".ItemProgression_DropDownContainer select[id^=controlDropdown]";
    const matrixOptionValues = `[...document.querySelector(${JSON.stringify(matrixSelect)}).options].map(option => option.value)`;
    const matrixNames = `[...document.querySelectorAll("${matrix} .ItemProgression_ItemLabel")].map(label => label.textContent)`;
    await translated(`${matrix} .ItemProgression_ItemLabel`, ["聚焦项链", "扼杀链甲", "菌丝核心"]);
    const simplifiedNames = await page.evaluate(matrixNames);
    assert.ok(simplifiedNames.length >= 140 && simplifiedNames.every(name => /\p{Script=Han}/u.test(name)));
    const matrixValues = await page.evaluate(matrixOptionValues);
    await translated(`${matrix} th`, ["D 档", "E 档"]);
    await until(page, `[...document.querySelector(${JSON.stringify(matrixSelect)}).options]
      .some(option => option.value === "Defence Types" && option.label === "防御类型")`);
    await translated(matrixSelect, ["按分档显示全部"]);
    await setLanguage("zh-TW");
    await translated(`${matrix} .ItemProgression_ItemLabel`, ["專注護身符", "貪婪鎧甲", "菌潮核心"]);
    const traditionalNames = await page.evaluate(matrixNames);
    assert.equal(traditionalNames.length, simplifiedNames.length);
    assert.ok(traditionalNames.every(name => /\p{Script=Han}/u.test(name)));
    assert.deepEqual(await page.evaluate(matrixOptionValues), matrixValues);
    await setLanguage("zh-CN");
    await openSection("带记忆丝缕的物品");
    await openRule("A 档：记忆丝缕数量较多");
    await translated(".operatorSliderTitle", ["记忆丝缕："]);
    await setLanguage("zh-TW");
    await translated(".operatorSliderTitle", ["記憶絲縷："]);
    await translated(ruleTitles, ["A 檔：記憶絲縷數量較多"]);
    await setLanguage("zh-CN");
    const mercenaries = `[...document.querySelectorAll(".AccordionLabel")]
      .find(el => el.getClientRects().length && el.textContent === "已鉴定词缀：佣兵")`;
    if (!await page.evaluate(`Boolean(${mercenaries})`)) await openSection("联盟专属物品与词缀");
    await page.evaluate(`(() => {
      const title = [...document.querySelectorAll(".AccordionLabel")].find(el => el.textContent === "已鉴定词缀：佣兵");
      const {x, y} = title.getBoundingClientRect();
      title.parentElement.dispatchEvent(new MouseEvent("contextmenu", {button:2,clientX:x,clientY:y,bubbles:true,cancelable:true}));
    })()`);
    await translated("#RC_EnableAll", ["启用", "「已鉴定词缀：佣兵」的所有规则"]);
    await translated("#RC_DisableAll", ["停用", "「已鉴定词缀：佣兵」的所有规则"]);
    await setLanguage("zh-TW");
    await translated("#RC_EnableAll", ["啟用", "的所有規則"]);
    await setLanguage("en");
    await translated("#RC_EnableAll", ["Turn ON all 'Identified Mods: Mercenaries' rules"]);
    await setLanguage("zh-CN");
    assert.equal(await page.evaluate(compile), english, "Localized basetype matrix, memory conditions and rule menu changed filter output");
    console.log("Verified bilingual basetype matrix, stable option values, memory strand rule and section menu");
    await auditEnglish(page, "campaign currency", "#visualOuterDiv");
    if (process.argv.includes("--inspect")) console.log("CUSTOMIZE\n" + (await page.evaluate("document.body.innerText.slice(0, 4400)")));
    if (process.argv.includes("--inspect")) {
      page.on("Runtime.exceptionThrown", ({ exceptionDetails }) => console.log(exceptionDetails.exception?.description ?? exceptionDetails.text));
      page.on("Network.loadingFailed", ({ errorText, type }) => {
        if (type === "Fetch" || type === "XHR") console.log(type, errorText);
      });
      await page.send("Runtime.enable");
      await page.send("Network.enable");
    }
    await page.evaluate("gFilterBlade.screenSelector.selectDiv('simulate')");
    await until(page, "document.body.innerText.includes('生成掉落')", 35);
    await translated("#LootSimulatorDiv button[id^=ItemReCreatorPullInputBtn]", ["导入物品"]);
    await auditEnglish(page, "simulate", "#LootSimulatorDiv");
    await until(page, "[...document.querySelectorAll('#LootSimulatorDiv .VisualUtilityItemLabel')].some(e=>/[\\u3400-\\u9fff]/.test(e.textContent))", 20);
    if (process.argv.includes("--inspect")) console.log("SIMULATE\n" + (await page.evaluate("document.body.innerText.slice(0, 2600)")));
    await page.evaluate("gFilterBlade.screenSelector.selectDiv('style')");
    await until(page, "document.body.innerText.includes('全局过滤器主题')");
    await auditEnglish(page, "themes");
    if (process.argv.includes("--inspect")) console.log("THEMES\n" + (await page.evaluate("document.body.innerText.slice(0, 2600)")));
    await page.evaluate("gFilterBlade.screenSelector.selectDiv('advanced')");
    await until(page, "document.body.innerText.includes('过滤器结构')");
    await auditEnglish(page, "advanced");
    await page.evaluate("gFilterBlade.screenSelector.selectDiv('download')");
    await until(page, "document.querySelector('#DlScreen_WizardHeaderStepsText2').textContent === '导出'");
    await auditEnglish(page, "export");
    if (process.argv.includes("--inspect")) console.log("EXPORT\n" + (await page.evaluate("document.body.innerText.slice(0, 2600)")));

    const search = "gFilterBlade.loggedGlobals.globalUserSearch";
    const desktopInput = "#globalSearchInput";
    const mobileInput = "#mobileGlobalSearchInput";
    const searchFor = async (selector, query, expected, englishQuery = false) => {
      const input = `document.querySelector(${JSON.stringify(selector)})`;
      const event = englishQuery ? 'new KeyboardEvent("keyup", { key: "b", bubbles: true })'
        : 'new InputEvent("input", { bubbles: true })';
      const results = selector === mobileInput ? `${input}?.nextElementSibling` : `${search}.mostRecentTooltipObject`;
      await page.evaluate(`(() => {
        const input = ${input};
        input.focus();
        input.value = ${JSON.stringify(query)};
        input.dispatchEvent(${event});
      })()`);
      await until(page, `${results}?.textContent.includes(${JSON.stringify(expected)})`);
    };
    await page.send("Emulation.setDeviceMetricsOverride", { width: 1500, height: 900, deviceScaleFactor: 1, mobile: false });
    await until(page, "!gFilterBlade.loggedGlobals.isMobile");
    await searchFor(desktopInput, "Divine Orb", "神圣石 · 顶级通货第 1 档", true);
    await searchFor(desktopInput, "神圣", "神圣石");
    await searchFor(desktopInput, "神聖", "神圣石");
    await searchFor(desktopInput, "聖玉", "崇神石");
    await searchFor(desktopInput, "圣玉", "崇神石");
    await searchFor(desktopInput, "命運卡", "命运卡");
    await setLanguage("zh-TW");
    await searchFor(desktopInput, "崇神石", "聖玉");
    await searchFor(desktopInput, "無此名稱測試", "未找到匹配的過濾規則");
    await page.evaluate(`(() => {
      const input = document.querySelector("#globalSearchInput");
      const data = new DataTransfer();
      data.setData("text/plain", "聖玉");
      input.value = "";
      input.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: data }));
    })()`);
    await until(page, `${search}.firstResultButton?.textContent.includes("聖玉")`);
    await page.evaluate(`(() => {
      const input = document.querySelector("#globalSearchInput");
      input.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
      input.value = "神圣";
      input.dispatchEvent(new InputEvent("input", { bubbles: true, isComposing: true }));
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", isComposing: true, bubbles: true }));
      input.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
      input.dispatchEvent(new KeyboardEvent("keyup", { key: "Enter", bubbles: true }));
    })()`);
    await until(page, `${search}.firstResultButton?.textContent.includes("神聖石")`);
    await page.evaluate(`document.querySelector("#globalSearchInput").dispatchEvent(
      new KeyboardEvent("keyup", { key: "Enter", bubbles: true })
    )`);
    await until(page, `${search}.clickedResultHistory[0]?.searchInput === "Divine Orb"`);
    await page.send("Emulation.setDeviceMetricsOverride", { width: 600, height: 900, deviceScaleFactor: 1, mobile: false });
    await until(page, "gFilterBlade.loggedGlobals.isMobile");
    await page.evaluate('document.querySelector("#openSearchBtn").click()');
    await until(page, 'document.querySelector("#mobileGlobalSearchInput")');
    await searchFor(mobileInput, "崇神石", "聖玉");
    await page.send("Emulation.clearDeviceMetricsOverride");
    await setLanguage("zh-CN");
    console.log("Verified bilingual global search, native English results, paste, IME confirmation, Enter to jump, and mobile results");

    await page.send("Page.navigate", { url: "https://www.filterblade.xyz/?game=Poe2" });
    await page.send("Emulation.setDeviceMetricsOverride", { width: 1500, height: 900, deviceScaleFactor: 1, mobile: false });
    await until(page, "location.search === '?game=Poe2' && document.querySelector('#startBigBtn_Customizer')?.textContent.includes('自定义')", 35);
    await until(page, ready, 35);
    assert.equal(await page.evaluate("gFilterBlade.gameType"), "Poe2");
    await until(page, "!gFilterBlade.loggedGlobals.isMobile");
    assert.equal(await page.evaluate("document.documentElement.dataset.filterbladeZhLanguage"), "zh-CN");
    await page.evaluate("document.querySelector('#startBigBtn_Customizer').click()");
    await until(page, "document.body.innerText.includes('引路石、石板与玩法钥匙')", 30);
    await page.evaluate("[...document.querySelectorAll('.AccordionLabel')].find(e => e.textContent === '通货').parentElement.click()");
    await until(page, "[...document.querySelectorAll('.VisualUtilityItemLabel')].some(e => e.textContent.trim() === '神圣石')");
    await searchFor(desktopInput, "神圣石", "神圣石");
    await searchFor(desktopInput, "神聖石", "神圣石");
    await searchFor(desktopInput, "Divine Orb", "神圣石", true);
    await page.evaluate("document.querySelector('#globalSearchInput').blur()");
    await setLanguage("zh-TW");
    await until(page, "document.body.innerText.includes('換界石、碑牌與玩法鑰匙')");
    await until(page, "[...document.querySelectorAll('.VisualUtilityItemLabel')].some(e => e.textContent.trim() === '神聖石')");
    for (const section of ["換界石、碑牌與玩法鑰匙", "換界石", "特殊換界石"]) {
      await openSection(section);
    }
    await translated(ruleTitles, ["譫妄附魔（高檔）", "已汙染且有至少 7 條詞綴（高檔）"]);
    await translated(".VisualUtilityItemLabel", ["換界石"]);
    await translated("#visualOuterDiv", ["下方規則會醒目顯示其餘稀有換界石"]);
    await setLanguage("zh-CN");
    await translated(ruleTitles, ["惊悸迷雾附魔（高档）", "已腐化且有至少 7 条词缀（高档）"]);
    await translated(".VisualUtilityItemLabel", ["引路石"]);
    await translated("#visualOuterDiv", ["下方规则会高亮其余稀有引路石"]);
    await stageCustomizerAudit();
    const poe2Filter = await page.evaluate(compile);
    for (const [locale, title, help, effect] of [
      ["zh-TW", "15 階換界石", "用於處理上方規則未比對的其餘換界石", "重置一件物品上詞綴的數值"],
      ["zh-CN", "15 阶引路石", "用于处理上方规则未匹配的其余引路石", "重置一件物品上的属性的数值"],
    ]) {
      await setLanguage(locale);
      await translated("#customizer-text-audit > label", [title, help]);
      const { count, missing } = await readCustomizerAudit();
      assert.ok(count >= 570, "PoE2 Customizer audit did not load the expected rule tree");
      assert.deepEqual(missing, [], `Untranslated PoE2 Customizer text in ${locale}`);
      await page.evaluate("gFilterBlade.screenSelector.selectDiv('overview')");
      await translated("#StyleSummaryDiv .VisualUtilityItemHoverBoxLabel[style*='pre-line']", [effect]);
      assert.equal(await page.evaluate(compile), poe2Filter);
      console.log(`Verified ${count} PoE2 Customizer text fragments and live item tooltips in ${locale}`);
    }
    await setLanguage("en");
    await translated("#StyleSummaryDiv .VisualUtilityItemHoverBoxLabel[style*='pre-line']", [
      "Randomises the numeric values of modifiers on an item",
    ]);
    assert.equal(await page.evaluate(compile), poe2Filter, "Localization changed the PoE2 filter output");

    for (const [locale, copy] of [
      ["zh-CN", ["禁断仪式", "出售用稀有物品：第 1 章", "优先显示所选装备类别", "带阶级的稀有物品",
        "深色模式", "终局引路石", "配置掉落生成设置", "液化情感", "紧弦战弩", "已双重腐化"]],
      ["zh-TW", ["禁忌儀式", "出售用稀有物品：第 1 章", "優先顯示所選裝備種類", "有階級的稀有物品",
        "深色模式", "終局換界石", "設定掉落產生選項", "液態情感", "緊繃十字弓", "已雙重汙染"]],
    ]) {
      await setLanguage(locale);
      const open = id => page.evaluate(`hideModalBox_Force(); document.getElementById('startBigBtn_${id}').click()`);
      const clickModalButton = async label => {
        const button = `[...document.querySelectorAll('.ModalBox_Content button')]
          .find(button => button.getClientRects().length && (button.firstChild?.textContent.trim() === ${JSON.stringify(label)} ||
            button.textContent.trim() === ${JSON.stringify(label)}))`;
        await until(page, `Boolean(${button})`);
        await page.evaluate(`${button}.click()`);
      };
      await open("BaseFilter");
      await translated(modal, [copy[0]]);
      for (const [mode, option] of [[locale === "zh-CN" ? "剧情" : "劇情", copy[1]],
        [locale === "zh-CN" ? "终局" : "終局", copy[2]]]) {
        await open("Wizard");
        await clickModalButton(mode);
        const sorceress = locale === "zh-CN" ? "魔巫" : "女術者";
        await translated(".buildWizardButton", [sorceress]);
        await page.evaluate(`[...document.querySelectorAll('.buildWizardButton')]
          .find(button => button.getClientRects().length && button.textContent.trim() === ${JSON.stringify(sorceress)}).click()`);
        await translated(modal, [option]);
      }
      await open("Strictness");
      await clickModalButton(locale === "zh-CN" ? "高级模式" : "高級模式");
      await translated(modal, [copy[3]]);
      await open("Styles");
      await translated("#Overview_BaseFilterOptionDarkMode", [copy[4]]);
      await page.evaluate("hideModalBox_Force(); gFilterBlade.screenSelector.selectDiv('overview')");
      await translated("#StyleSummaryDiv", [copy[5]]);
      await page.evaluate("gFilterBlade.screenSelector.selectDiv('simulate')");
      await translated("#LootSimulatorDiv svg > title", [copy[6]]);
      await until(page, "document.querySelector('#LS_ConfigureItemBtn')?.getClientRects().length");
      await until(page, "document.querySelector('#LS_Container .VisualUtilityItemLabel')?.getClientRects().length");
      await page.evaluate("void gFilterBlade.lootSimulator.displayConfigPopUp()");
      await translated(modal, [copy[7]]);
      await page.evaluate(`hideModalBox_Force();
        if (!document.getElementById('LootSim_ItemPreviewer_DropDowncategory')?.getClientRects().length) {
          document.getElementById('LS_ConfigureItemBtn').click();
        }`);
      for (const [field, value] of [["category", "Caster & Ranged Weapons"], ["Class", "Crossbows"],
        ["BaseType", "Tense Crossbow"], ["coreStatsRarity", "Rare"]]) {
        const select = `document.getElementById('LootSim_ItemPreviewer_DropDown${field}')`;
        await until(page, `Boolean(${select})`);
        await page.evaluate(`(() => {
          const select = ${select};
          select.value = ${JSON.stringify(value)};
          select.dispatchEvent(new Event('change', { bubbles: true }));
        })()`);
      }
      const base = "document.getElementById('LootSim_ItemPreviewer_DropDownBaseType')";
      await until(page, `${base}?.selectedOptions[0]?.label === ${JSON.stringify(copy[8])}`);
      assert.equal(await page.evaluate(`${base}.value`), "Tense Crossbow");
      await translated("#LS_ItemConfig_SidePanel", [copy[9]]);
      await page.evaluate("gFilterBlade.screenSelector.selectDiv('start')");
      console.log(`Verified PoE2 overview, setup dialogs and simulator controls in ${locale}`);
    }
  }
} finally {
  try { await call("Browser.close"); } catch { browser.kill(); }
  if (browser.exitCode === null) await new Promise(resolve => browser.once("exit", resolve));
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
