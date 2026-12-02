# FilterBlade 中文

Chrome、Edge 和支持本地扩展的 Codex 内置浏览器可使用此 Manifest V3 扩展。打开 [FilterBlade PoE1](https://www.filterblade.xyz/?game=Poe1) 或 [FilterBlade PoE2](https://www.filterblade.xyz/?game=Poe2) 后，点击工具栏的扩展图标，选择「简体中文（国服）」「繁體中文（台服）」或「English」。页面会立即更新，并记住下次使用的语言。

## 安装

1. 解压 `FilterBladeMYZH-v1.5.8.zip`。源码仓库中的 `extension` 目录也可直接加载。
2. 在地址栏输入 `chrome://extensions`。Edge 用户输入 `edge://extensions`。
3. 打开「开发者模式」，选择「加载已解压的扩展程序」，选中包含 `manifest.json` 的目录。
4. 打开 FilterBlade。已经打开的页面会自动开始翻译。

更新已加载的版本时，把新版 ZIP 中的文件覆盖到先前加载的目录，在扩展管理页点击「重新加载」。扩展会在已打开的 FilterBlade 页面中恢复翻译，保留当前编辑状态。从 v1.4.2 或更早版本升级时，已经被旧版改写的文字可能需要在保存编辑后刷新一次，才能随语言切换还原。

如果已在 PoE2「说」中文里启用实验性的 FilterBlade 汉化，先关闭那一项再刷新本站，以免两个扩展同时改写页面文字。

## 翻译范围

PoE1 主要覆盖首页及入门说明、我的过滤器、流派自动调整、严格度、游戏模式、配色与音效、自定义规则、掉落模拟、主题、高级工具和导出页面。物品名称涵盖通货、基底、传奇、地图、命运卡、宝石、圣甲虫和丝线等。

PoE2 覆盖共用界面、自定义页规则、概览、模拟掉落、主题、高级工具和导出，以及通货、装备基底、传奇、宝石、引路石等游戏词条。物品提示包含通货效果、装备固定词缀、符文效果和掉落来源。两个版本的顶部搜索框均支持简体、繁体和英文。

在简中或繁中界面的「自定义」里，可输入当前语言或英文的部分名称，或直接提交任一版本的完整译名。候选显示当前语言的译名及英文原名，规则保存英文基底值。同名时请从候选列表确认英文原名。

扩展在浏览器内翻译界面和匹配搜索词，设置保存在本地。导出文件由 FilterBlade 照常生成。

扩展弹窗中的「显示字体」提供「跟随语言」「Pico」和「MiSans」。选择后立即更新 FilterBlade 页面和扩展弹窗，并记住选择。语言和字体分别设置。选择 MiSans 时，简中使用 MiSans，台服繁中使用 MiSans TC。

「跟随语言」使用系统字体，简中优先使用微软雅黑等字体，台服繁中优先使用微軟正黑體等字体。Pico 随扩展提供。使用源码目录时，如需 MiSans，请从小米官网下载原版 MiSans 和 MiSans TC 的 Regular TTF，分别以 `MiSans-Regular.ttf` 与 `MiSansTC-Regular.ttf` 放入 `extension/fonts/`，再重新加载扩展。MiSans 由小米科技有限责任公司提供，许可及版权声明见 `extension/fonts/MiSans/`。[MiSans 官网](https://hyperos.mi.com/font/zh/download/)

## 许可

本项目的原创代码与译文使用 [MIT 许可证](LICENSE)。游戏名称、原始术语资料和第三方字体适用各自的权利声明。Pico 的来源和许可证见 [字体声明](extension/fonts/Pico/NOTICE.md)。

## 术语来源与维护

- 简中优先使用 `cn-poe-utils-check/data/db` 的国服客户端物品、传奇和技能配对数据。其他译名由 PoEDB 简中图鉴的物品链接和基底记录核对，来源记录在 `scripts/terms-catalog-cn.csv`、`scripts/terms-330.csv` 和 `scripts/terms-currency.csv`。查不到国服译名的物品保留英文。例如 Sacred Orb 显示为「崇神石」。[简中图鉴](https://poedb.tw/cn/Items) · [FilterBlade PoE1 基底清单](https://www.filterblade.xyz/datafiles/other/BasetypeStorage.csv)
- 界面译文写在 `extension/ui.js`。标签依据 [FilterBlade 实站](https://www.filterblade.xyz/?game=Poe1) 和 [NeverSink 的 PoE1 自定义配置](https://github.com/NeverSinkDev/FilterBlade-Public-Assets/tree/main/FbPoe1Configs)。
- 物品说明依据 FilterBlade 当前的英文文案，核对本地 PoE1 属性数据库和 [PoEDB 英文通货索引](https://poedb.tw/us/Stackable_Currency)、[简体中文通货索引](https://poedb.tw/cn/Stackable_Currency)。手工补译写在 `scripts/effect-overrides.tsv`。
- 繁中物品名优先使用工作区的 PoE1 台服词库，并由 PoEDB 台服通货索引和 `scripts/terms-330-tw.csv` 补齐新版词条。缺少台服对应词条时，从已有译文转写繁体字形。例如 Sacred Orb 显示为「聖玉」。[台服通货索引](https://poedb.tw/tw/Stackable_Currency)
- PoE2 物品译名分别来自 WeGame 国服和 Steam 客户端繁中游戏数据。例如 Waystone 在国服为「引路石」，在台服为「換界石」。缺少对应语言译名或同名有冲突时保留英文。[国服引路石](https://poe2db.tw/cn/Waystones) · [台服換界石](https://poe2db.tw/tw/Waystones)
- PoE2 界面文案写在 `extension/poe2-ui.js`。用 `scripts/build-poe2-terms.py --wegame-db <国服数据库> --steam-client <Steam 安装目录> --tools <ggpk2_zh 工具目录>` 可重建 PoE2 词库。加上 `--filterblade-bases <PoE2 BasetypeStorage.csv>` 和 `--bonus-item-info <PoE2 bonusItemInfo.json>` 可同时重建物品说明。物品说明优先匹配各客户端的通货表和词缀模板，手工补译保存在 `scripts/poe2-effect-overrides.tsv`。[FilterBlade PoE2 数据](https://github.com/NeverSinkDev/FilterBlade-Public-Assets/tree/main/FbPoe2Configs)
- 功能参考 [PoE2「说」中文](https://chromewebstore.google.com/detail/eddimneeipckggkmpnhockahnhbbcpkc) 的页面汉化开关及 [Poe Market Zh](https://chromewebstore.google.com/detail/ipnmbepaghlkapopikbpcchblhfkieed) 的词典式汉化。此包供本地加载。

在工作区用 Windows 版 Python 3 重建词库。将下面的 `BasetypeStorage.csv` 路径替换成下载的 PoE1 基底清单路径。

```powershell
python ./filterblade-poe1-zh/scripts/build-terms.py --filterblade-bases ./BasetypeStorage.csv
python ./filterblade-poe1-zh/scripts/build-effects.py ./BasetypeStorage.csv ./currency-en.html ./currency-cn.html
python ./filterblade-poe1-zh/scripts/build-traditional.py ./currency-en.html ./currency-tw.html
```

更新简中图鉴配对时，可给 `build-terms.py` 加上 `--poedb-catalog-dir`，指向保存了 `us-*.html`、`cn-*.html` 分类页和 `item-cn-*.html` 物品详情页的目录。

用 Node.js 运行 Chrome 测试。请先在 `extension/fonts/` 放入上文所述的 MiSans 字体，以验证字体切换。默认使用本地页面样本，加入 `--live` 可验证真实站点和过滤器编译结果。

```powershell
node ./filterblade-poe1-zh/tests/browser.mjs --live
```
