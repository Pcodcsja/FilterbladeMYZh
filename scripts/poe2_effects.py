"""Match FilterBlade item descriptions against the PoE2 clients' item and stat text."""

from collections import defaultdict
import csv
import json
from pathlib import Path
import re
import sqlite3
from tempfile import TemporaryDirectory


PROJECT = Path(__file__).resolve().parents[1]
HAN = re.compile(r"[\u3400-\u9fff]")
SLOT = re.compile(r"\{(\d+)(?::([^}]+))?\}")
NUMBER = r"[-+]?\d+(?:\.\d+)?(?:-\d+(?:\.\d+)?)?"
PREFIXES = {
    "Armour": ("护甲", "護甲"), "Martial Weapon": ("战斗武器", "軍用武器"),
    "Wand or Staff": ("法杖或长杖", "法杖或長杖"), "Weapon": ("武器", "武器"),
    "Martial Weapon, Wand or Staff": ("战斗武器、法杖或长杖", "軍用武器、法杖或長杖"),
    "Caster Weapon": ("施法武器", "施法武器"), "All Equipment": ("所有装备", "所有裝備"),
    "Shields and Bucklers": ("盾牌与轻盾", "盾與輕盾"),
    "One Hand Mace or Quarterstaff": ("单手锤或节杖", "單手錘或細杖"),
    "Quarterstaff or Spear": ("节杖或战矛", "細杖或長矛"),
    "Crossbow, Bow or Spear": ("战弩、弓或战矛", "十字弓、弓或長矛"),
    "One Hand Mace, Two Hand Mace or Talisman": ("单手锤、双手锤或魔符", "單手錘、雙手錘或魔符"),
}


def display(value):
    return re.sub(r"\[([^\[\]|]+)\|([^\[\]]+)\]|\[([A-Za-z][A-Za-z ]+)\]",
                  lambda m: m[2] or m[3], value)


def normalize(value):
    value = display(value).replace("\\n", " ").replace("’", "'").replace("–", "-").replace("—", "-")
    return " ".join(value.lower().split()).rstrip(".")


def stat_key(value):
    return re.sub(r"\(([-+]?\d+(?:\.\d+)?-\d+(?:\.\d+)?)\)", r"\1", normalize(value))


def currency_descriptions(en_bases, zh_bases, english, chinese):
    localized = {zh_bases[index][0]: description for index, description in chinese
                 if index is not None and index < len(zh_bases) and description}
    for index, source in english:
        if index is None or index >= len(en_bases) or not source:
            continue
        item_id, name = en_bases[index]
        if item_id in localized:
            yield name, source, localized[item_id]


class StatDescriptions:
    def __init__(self, pairs):
        self.exact = defaultdict(set)
        self.patterns = defaultdict(list)
        for source, target in pairs:
            if not source or not target or not HAN.search(target):
                continue
            key, value = stat_key(source), display(target).strip()
            slots = SLOT.findall(key)
            if not slots:
                if not SLOT.search(value):
                    self.exact[key].add(value)
                continue
            indexes = [index for index, _ in slots]
            if len(indexes) != len(set(indexes)) or {i for i, _ in SLOT.findall(value)} != set(indexes):
                continue
            signature = SLOT.sub("#", key)
            pattern = re.compile(SLOT.sub(lambda m: f"(?P<n{m[1]}>{NUMBER})", re.escape(key).replace(r"\{", "{").replace(r"\}", "}")))
            self.patterns[signature].append((pattern, value))

    def lookup(self, text):
        key = stat_key(text)
        values = self.exact[key]
        if len(values) == 1:
            return next(iter(values))
        # Literal digits in a template are allowed alongside placeholders.
        variants = {key}
        for match in reversed(list(re.finditer(NUMBER, key))):
            variants |= {s[:match.start()] + "#" + s[match.end():] for s in variants}
            if len(variants) > 64:
                return None
        for signature in variants - {key}:
            for pattern, template in self.patterns.get(signature, ()):
                match = pattern.fullmatch(key)
                if match:
                    def render(slot):
                        value = match[f"n{slot[1]}"]
                        sign = value[0] if value[0] in "+-" else ""
                        magnitude = value[len(sign):]
                        if "-" in magnitude:
                            value = sign + "(" + magnitude.replace("-", "–") + ")"
                        if slot[2] and slot[2].startswith("+") and value[0] not in "+-":
                            return "+" + value
                        return value
                    values = values | {SLOT.sub(render, template)}
        if len(values) == 1:
            return next(iter(values))


def wegame_data(database):
    with sqlite3.connect(database.resolve().as_uri() + "?mode=ro", uri=True) as conn:
        def rows(table, locale, fields):
            selectors = ",".join("json_extract(fields, ?)" for _ in fields)
            return conn.execute(f"SELECT {selectors} FROM dat WHERE table_name=? AND locale=? ORDER BY row_index",
                                (*[f"$.{f}" for f in fields], table, locale)).fetchall()

        en, zh = "base", "zh-CN"
        bases, currency = ("Id", "Name"), ("BaseItemType", "Description")
        descriptions = list(currency_descriptions(rows("baseitemtypes", en, bases), rows("baseitemtypes", zh, bases),
                                                  rows("currencyitems", en, currency), rows("currencyitems", zh, currency)))
        templates = conn.execute(
            """SELECT e.template, z.template FROM stat_variant e JOIN stat_variant z
               ON z.asset_id=e.asset_id AND z.block_line=e.block_line AND z.stat_ids=e.stat_ids
               AND z.conditions=e.conditions AND z.handlers=e.handlers
               WHERE e.locale='en' AND z.locale='zh-CN'"""
        ).fetchall()
    return descriptions, templates


def steam_stats(files):
    from poe2_sdparse import parse_file

    with TemporaryDirectory(prefix="filterblade-poe2-stats-") as temporary:
        path = Path(temporary) / "stats.csd"
        for raw in files:
            source = raw.decode("utf-16")
            if 'lang "Traditional Chinese"' not in source:
                continue
            # Match the game parser's indentation for declaration lines.
            source = re.sub(r'(?m)^ +(?=\d|lang ")', "\t", source)
            path.write_text(source, encoding="utf-16")
            for block in parse_file(path):
                by_condition = defaultdict(list)
                for variant in block.variants.get("Traditional Chinese", ()):
                    by_condition[(variant.cond_key, tuple(variant.handlers))].append(variant.text)
                for variant in block.variants.get("English", ()):
                    for target in by_condition[(variant.cond_key, tuple(variant.handlers))]:
                        yield variant.text, target


def steam_data(rows, files):
    tw = "traditional chinese/"
    bases, currency = ("Id", "Name"), ("BaseItemType", "Description")
    descriptions = list(currency_descriptions(list(rows("baseitemtypes", bases)), list(rows("baseitemtypes", bases, tw)),
                                              rows("currencyitems", currency), rows("currencyitems", currency, tw)))
    return descriptions, steam_stats(files())


def item_line(text, stats, terms, locale):
    source, colon, mod = text.partition(": ")
    if colon:
        prefix, bonded = source.removesuffix(" (Bonded)"), source.endswith(" (Bonded)")
        label = (PREFIXES.get(prefix) or terms.get(prefix) or (None, None))[locale]
        if label and (line := item_line(mod, stats, terms, locale)):
            suffix = ("（羁绊）", "（羈絆）")[locale] if bonded else ""
            return label + suffix + "：" + line
    skill = re.fullmatch(r"Grants (?:the )?Skill: (.+)", text, re.IGNORECASE)
    if skill and (name := terms.get(skill[1], (None, None))[locale]):
        return ("赋予技能：", "賦予技能：")[locale] + name
    flask = re.fullmatch(r"Recovers (\d+) (Life|Mana) over (\d+(?:\.\d+)?) seconds", text)
    if flask:
        resource = "生命" if flask[2] == "Life" else "魔力"
        return f"{flask[3]} 秒内回复 {flask[1]} {resource}" if locale == 0 else f"{flask[3]} 秒內回復 {flask[1]} {resource}"
    combine = re.fullmatch(r"(?:A stack of|Combine) (\d+) (?:shards becomes|Splinters to create) (?:an? )?(.+?)\.?",
                           text, re.IGNORECASE)
    if combine and (name := terms.get(combine[2], (None, None))[locale]):
        return f"集齐 {combine[1]} 个碎片可合成{name}。" if locale == 0 else f"集齊 {combine[1]} 個碎片可合成{name}。"
    if value := stats.lookup(text):
        return value
    increase = re.fullmatch(r"([\d.-]+)% increased (.+)", text)
    if increase:
        value, stat = increase.groups()
        names = {
            "Armour, Evasion and Energy Shield": ("护甲、闪避和能量护盾", "護甲、閃避與能量護盾"),
            "Rarity of Items found": ("物品稀有度", "物品稀有度"),
            "Cooldown Recovery Rate": ("冷却回复速度", "冷卻時間恢復率"),
            "Curse Magnitudes": ("诅咒强度", "詛咒幅度"),
            "Critical Hit Chance": ("暴击率", "暴擊率"),
            "Block chance": ("格挡率", "格擋率"),
            "Stun Buildup": ("晕眩积蓄值", "暈眩累積"),
            "Experience gain": ("获得的经验值", "獲得的經驗值"),
            "Spirit": ("精魂", "精魂"),
        }
        if stat in names:
            value = f"({value.replace('-', '–')})" if "-" in value else value
            name = names[stat][locale]
            return f"{name}提高 {value}%" if locale == 0 else f"增加 {value}% {name}"
    added = re.fullmatch(r"Adds (\d+) to (\d+) (Fire|Cold|Lightning|Chaos|Physical) [Dd]amage", text)
    if added:
        damage = {"Fire": ("火焰", "火焰"), "Cold": ("冰霜", "冰冷"), "Lightning": ("闪电", "閃電"),
                  "Chaos": ("混沌", "混沌"), "Physical": ("物理", "物理")}[added[3]][locale]
        return f"附加 {added[1]} 至 {added[2]} {damage}" + ("伤害", "傷害")[locale]
    attribute = re.fullmatch(r"\+([\d-]+) to (Strength|Dexterity|Intelligence|Accuracy Rating|all Attributes|Maximum Quality)", text)
    if attribute:
        value = attribute[1]
        value = f"({value.replace('-', '–')})" if "-" in value else value
        name = {"Strength": ("力量", "力量"), "Dexterity": ("敏捷", "敏捷"), "Intelligence": ("智慧", "智慧"),
                "Accuracy Rating": ("命中值", "命中值"), "all Attributes": ("全属性", "全部能力值"),
                "Maximum Quality": ("品质上限", "最大品質")}[attribute[2]][locale]
        return f"+{value} {name}"
    recovery = re.fullmatch(r"Regenerate ([\d.-]+)% of maximum Life per second", text)
    if recovery:
        value = recovery[1]
        value = f"({value.replace('-', '–')})" if "-" in value else value
        return f"每秒回复生命上限的 {value}%" if locale == 0 else f"每秒回復 {value}% 最大生命"
    minion = re.fullmatch(r"Minions (?:deal ([\d-]+)% increased Damage|have (\d+)% increased (maximum Life|Area of Effect))", text)
    if minion:
        value = minion[1] or minion[2]
        value = f"({value.replace('-', '–')})" if "-" in value else value
        name = {"maximum Life": ("生命上限", "最大生命"), "Area of Effect": ("效果区域", "範圍效果"),
                None: ("伤害", "傷害")}[minion[3]][locale]
        return f"召唤生物的{name}提高 {value}%" if locale == 0 else f"召喚物增加 {value}% {name}"


def bonus_texts(data):
    if isinstance(data, dict):
        for key, value in data.items():
            if key in {"text", "description"} and isinstance(value, str) and value.strip():
                yield value.strip()
            else:
                yield from bonus_texts(value)
    elif isinstance(data, list):
        for value in data:
            yield from bonus_texts(value)


def build(database, steam_sources, basetypes, terms, bonus_file):
    catalog = dict()
    with basetypes.open(encoding="utf-8-sig", newline="") as stream:
        for row in csv.DictReader(stream):
            for column in ("Game:Implicit 1", "Game:Implicit 2"):
                text = row[column].strip()
                if text:
                    catalog.setdefault(text, set()).add(row["BaseType"])
    if bonus_file:
        for text in bonus_texts(json.loads(bonus_file.read_text(encoding="utf-8-sig"))):
            catalog.setdefault(text, set())
    translated = [[{}, {}] for _ in range(2)]
    for locale, (currency, stat_pairs) in enumerate((wegame_data(database), steam_data(*steam_sources))):
        descriptions = {(name, normalize(source)): display(value) for name, source, value in currency}
        currency_pairs = [(source, value) for _, source, value in currency]
        for source, value in currency_pairs[:]:
            source_lines, localized_lines = source.splitlines(), value.splitlines()
            if len(source_lines) == len(localized_lines) == 2 and source_lines[1] == "Replaces other quality types":
                currency_pairs.append((source_lines[0], localized_lines[0]))
        stats = StatDescriptions(currency_pairs + list(stat_pairs))
        for text, names in catalog.items():
            key = normalize(text)
            exact = {descriptions[name, key] for name in names if (name, key) in descriptions}
            if len(exact) == 1:
                translated[locale][0][key] = exact.pop()
            for part in re.split(r"\\n|\r?\n", text):
                key = normalize(part)
                if key and (value := item_line(part.strip(), stats, terms, locale)):
                    translated[locale][1][key] = value

    payload = {}
    overrides = PROJECT / "scripts/poe2-effect-overrides.tsv"
    if overrides.is_file():
        with overrides.open(encoding="utf-8", newline="") as stream:
            for key, cn, tw in csv.reader(stream, delimiter="\t"):
                payload[normalize(key)] = [cn.replace("\\n", "\n"), tw.replace("\\n", "\n")]
    for key in sorted(set().union(*(table.keys() for tables in translated for table in tables))):
        payload.setdefault(key, [whole.get(key) or line.get(key) for whole, line in translated])
    destination = PROJECT / "extension/poe2-effects.js"
    lines = [f"  [{json.dumps(k, ensure_ascii=False)}]: {json.dumps(v, ensure_ascii=False)}," for k, v in sorted(payload.items())]
    destination.write_text("// Generated by scripts/build-poe2-terms.py from PoE2 client descriptions.\n"
                           "globalThis.FilterBladeZhPoe2Effects = {\n" + "\n".join(lines) + "\n};\n", encoding="utf-8")
    for index in range(2):
        untranslated = sorted({part.strip() for text in catalog for part in re.split(r"\\n|\r?\n", text)
                               if part.strip() and not (payload.get(normalize(text), [None, None])[index] or
                                                       payload.get(normalize(part), [None, None])[index])})
        print("PoE2 effect entries", index, sum(bool(values[index]) for values in payload.values()),
              "untranslated lines:", len(untranslated))
