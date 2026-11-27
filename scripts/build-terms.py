"""Build the offline PoE1 terminology table from workspace data (Windows, Python 3)."""

import argparse
import csv
from collections import defaultdict
import html
import json
from pathlib import Path
import re
from urllib.parse import unquote


ROOT = Path(__file__).resolve().parents[2]
CN = ROOT / "cn-poe-utils-check/data/db"
OUTPUT = Path(__file__).resolve().parents[1] / "extension/terms.js"
CATALOG = Path(__file__).with_name("terms-catalog-cn.csv")
HAN = re.compile(r"[\u3400-\u9fff]")


def json_data(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def csv_rows(path):
    with path.open(encoding="utf-8-sig", newline="") as stream:
        return list(csv.DictReader(stream))


def add(target, english, chinese):
    if not english or not chinese or not HAN.search(chinese) or HAN.search(english):
        return
    if english.startswith("[DNT]") or chinese.startswith("[DNT]"):
        return
    target[" ".join(english.split())] = " ".join(chinese.split())


def plain_label(markup):
    return " ".join(html.unescape(re.sub(r"<[^>]+>", "", markup)).split())


def item_links(path, allow_category_links=False):
    links = defaultdict(set)
    for attributes, label in re.findall(r"<a\b([^>]*)>(.*?)</a>", path.read_text(encoding="utf-8"), re.S):
        if not allow_category_links and 'data-hover="' not in attributes:
            continue
        href = re.search(r'\bhref="([^"?#/]+)"', attributes)
        if not href:
            continue
        name = plain_label(label)
        if name:
            links[html.unescape(href[1])].add(name)
    return links


def refresh_catalog(directory, applicable):
    # Match items by shared link. Discard ambiguous links and cross-page disagreements.
    matches = defaultdict(dict)
    for english in sorted(directory.glob("us-*.html")):
        chinese = directory / f"cn-{english.name[3:]}"
        if not chinese.is_file():
            continue
        categories = english.name == "us-Items.html"
        en, cn = item_links(english, categories), item_links(chinese, categories)
        for slug in en.keys() & cn.keys():
            sources = {name for name in en[slug] if name in applicable and not HAN.search(name)}
            labels = {name for name in cn[slug] if HAN.search(name) and not name.startswith("[DNT]")}
            if len(sources) == len(labels) == 1:
                matches[sources.pop()][labels.pop()] = f"https://poedb.tw/cn/{slug}"
    for path in directory.glob("item-cn-*.html"):
        slug = unquote(path.stem.removeprefix("item-cn-"))
        rows = re.findall(r'<div class="name">BaseType\s*(?:<span[^>]*></span>)?</div>\s*'
                          r'<div class="value">(.*?)</div>', path.read_text(encoding="utf-8"), re.S)
        names = {plain_label(row) for row in rows}
        sources = {name for name in names if name in applicable and not HAN.search(name)}
        labels = {name for name in names if HAN.search(name) and not name.startswith("[DNT]")}
        if len(sources) == len(labels) == 1:
            matches[sources.pop()] = {labels.pop(): f"https://poedb.tw/cn/{slug}"}
    if not matches:
        raise ValueError(f"No paired PoE1 item names found in {directory}")
    with CATALOG.open("w", encoding="utf-8", newline="") as stream:
        writer = csv.writer(stream, lineterminator="\n")
        writer.writerow(["source", "target", "reference"])
        for source, labels in sorted(matches.items(), key=lambda row: row[0].casefold()):
            if len(labels) == 1:
                target, reference = next(iter(labels.items()))
                writer.writerow([source, target, reference])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--filterblade-bases", type=Path, required=True,
                        help="FilterBlade PoE1 BasetypeStorage.csv or public BaseTypes.csv")
    parser.add_argument("--poedb-catalog-dir", type=Path,
                        help="Refresh the checked-in catalog from paired us-*.html and cn-*.html index pages")
    args = parser.parse_args()
    simple = {}
    for path in sorted((CN / "items").glob("*.json")):
        for row in json_data(path):
            add(simple, row.get("en"), row.get("zh"))
    for path in [CN / "uniques.ndjson", *sorted((CN / "skills").glob("*.ndjson"))]:
        for line in path.read_text(encoding="utf-8-sig").splitlines():
            if line.strip():
                row = json.loads(line)
                add(simple, row.get("en"), row.get("zh"))
    poe1_bases = {" ".join(row["BaseType"].split()) for row in csv_rows(args.filterblade_bases)}
    if args.poedb_catalog_dir:
        source = OUTPUT.with_name("traditional.js").read_text(encoding="utf-8")
        taiwanese = json.loads(source.split("Object.freeze(", 1)[1].rsplit(");", 1)[0])["terms"]
        refresh_catalog(args.poedb_catalog_dir, simple.keys() | poe1_bases | taiwanese.keys())
    names = {}
    for row in csv_rows(CATALOG):
        add(names, row["source"], row["target"])
    names.update(simple)
    for filename in ("terms-330.csv", "terms-currency.csv"):
        for row in csv_rows(Path(__file__).with_name(filename)):
            add(names, row["source"], row["target"])

    # Each line holds one mapping to keep diffs and terminology review straightforward.
    payload = json.dumps(dict(sorted(names.items(), key=lambda item: item[0].casefold())),
                         ensure_ascii=False, indent=2)
    OUTPUT.write_text("// Generated by scripts/build-terms.py.\n"
                      f"globalThis.FilterBladeZhTerms = Object.freeze({payload});\n", encoding="utf-8")
    print(f"{len(names)} verified Simplified terms, "
          f"{len(poe1_bases & names.keys())}/{len(poe1_bases)} FilterBlade base names matched")


if __name__ == "__main__":
    main()
