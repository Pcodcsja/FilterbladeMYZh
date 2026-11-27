"""Build local tooltip translations from FilterBlade and paired PoE1 currency indexes."""

import argparse
import csv
import html
import json
from pathlib import Path
import re


PROJECT = Path(__file__).resolve().parents[1]
STAT_DB = PROJECT.parent / "cn-poe-utils-check/data/db/stats/desc.json"
HAN = re.compile(r"[\u3400-\u9fff]")


def lines(markup):
    markup = re.sub(r"<br\s*/?>", "\n", markup, flags=re.I)
    return "\n".join(" ".join(line.split()) for line in
                     html.unescape(re.sub(r"<[^>]+>", "", markup)).splitlines() if line.strip())


def index(path):
    if path is None:
        return {}
    data = {}
    for block in path.read_text(encoding="utf-8-sig").split('<div class="flex-grow-1 ms-2">')[1:]:
        block = block.split('<div class="col">', 1)[0]
        anchor = re.search(r'<a[^>]*href="([^"]+)"[^>]*>(.*?)</a>', block, re.S)
        mods = re.findall(r'<div\s+class="(?:explicitMod|implicitMod)"[^>]*>(.*?)</div>', block, re.S)
        if anchor and mods:
            data[anchor[1]] = (lines(anchor[2]), "\n".join(map(lines, mods)))
    return data


def normalized(text):
    return " ".join(text.replace("\\n", " ").split()).lower()


def essence_effects_match(english, reference):
    # FilterBlade aggregates slots on different lines from the item index. Check the
    # effect text apart from slot names, punctuation, range formatting, and order.
    def stats(text):
        results = set()
        for part in text.replace("\\n", "\n").splitlines():
            if ":" not in part:
                continue
            _, effect = part.split(":", 1)
            effect = effect.lower().replace("—", "-")
            results.add(re.sub(r"[^a-z0-9.%+-]", "", effect))
        return results

    return len(stats(english)) > 1 and stats(english) == stats(reference)


def stat_translator():
    exact, patterns = {}, {}
    for row in json.loads(STAT_DB.read_text(encoding="utf-8-sig")):
        english, chinese = row.get("en"), row.get("zh")
        if not english or not chinese or "\n" in english:
            continue
        key = normalized(english)
        if "{0}" not in key:
            exact.setdefault(key, chinese)
        elif re.findall(r"\{\d+\}", key) == ["{0}"] and "{0}" in chinese:
            match = re.compile(re.escape(key).replace(re.escape("{0}"), r"(-?\d+(?:\.\d+)?)"))
            patterns.setdefault(key.partition("{0}")[0], {})[match] = chinese

    def convert(text):
        key = normalized(text)
        if key in exact:
            return exact[key]
        for prefix, candidates in patterns.items():
            if key.startswith(prefix):
                for pattern, chinese in candidates.items():
                    match = pattern.fullmatch(key)
                    if match:
                        return chinese.replace("{0}", match[1])
        return None

    return convert


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("filterblade_bases", type=Path)
    parser.add_argument("poedb_en", type=Path)
    parser.add_argument("poedb_cn", type=Path)
    args = parser.parse_args()
    english_index, chinese_index = index(args.poedb_en), index(args.poedb_cn)
    reference = {name: (text, chinese_index[slug][1]) for slug, (name, text) in english_index.items()
                 if slug in chinese_index}

    translated = {}
    with (PROJECT / "scripts/effect-overrides.tsv").open(encoding="utf-8-sig", newline="") as stream:
        for row in csv.DictReader(stream, delimiter="\t"):
            translated[normalized(row["source"])] = row["target"].replace("\\n", "\n")
    with args.filterblade_bases.open(encoding="utf-8-sig", newline="") as stream:
        current = list(csv.DictReader(stream))
    currency = [row for row in current if re.search(r"Currency|Fragment", row["Class"])]
    terms_script = (PROJECT / "extension/terms.js").read_text(encoding="utf-8")
    names = json.loads(terms_script.split("Object.freeze(", 1)[1].rsplit(");", 1)[0])
    translate_stat = stat_translator()
    phrases = {normalized(row[column]) for row in currency for column in ("Game:Implicit 1", "Game:Implicit 2")
               if row[column]}
    for row in currency:
        name = row["BaseType"]
        primary, secondary = row["Game:Implicit 1"], row["Game:Implicit 2"]
        if not primary or secondary or name not in reference or normalized(primary) in translated:
            continue
        source, chinese = reference[name]
        if HAN.search(chinese) and (normalized(primary) == normalized(source) or
                                   ("Essence" in name and essence_effects_match(primary, source))):
            translated[normalized(primary)] = chinese

    for row in currency:
        for column in ("Game:Implicit 1", "Game:Implicit 2"):
            source = row[column].strip()
            shard = re.fullmatch(r"A stack of (\d+) (shards|fragments) becomes (?:an? )?(.+)\.", source, re.I)
            combine = re.fullmatch(r"Combine (\d+) (?:splinters|fragments) to create (?:an? )?(.+)\.", source, re.I)
            if shard and shard[3] in names:
                translated.setdefault(normalized(source), f"堆叠 {shard[1]} 个碎片可合成{names[shard[3]]}。")
            if combine and combine[2] in names:
                translated.setdefault(normalized(source), f"集齐 {combine[1]} 个裂片可合成{names[combine[2]]}。")
            if source and normalized(source) not in translated:
                effects = [translate_stat(line) for line in source.replace("\\n", "\n").splitlines() if line.strip()]
                if effects and all(effects):
                    translated[normalized(source)] = "\n".join(effects)

    payload = json.dumps(dict(sorted(translated.items())), ensure_ascii=False, indent=2)
    (PROJECT / "extension/effects.js").write_text(
        "// Generated by scripts/build-effects.py.\n"
        f"globalThis.FilterBladeZhEffects = Object.freeze({payload});\n", encoding="utf-8")
    print(f"{len(phrases & translated.keys())}/{len(phrases)} currency and fragment descriptions matched directly")


if __name__ == "__main__":
    main()
