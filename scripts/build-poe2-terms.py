"""Build FilterBlade's PoE2 display names from WeGame and Steam client data."""

import argparse
from collections import defaultdict
from functools import lru_cache
import json
from pathlib import Path
import re
import sqlite3
import sys


NAME_FIELDS = {
    "baseitemtypes": "Name",
    "itemclasses": "Name",
    "activeskills": "DisplayedName",
    "characters": "Name",
    "ascendancy": "Name",
}
HAN = re.compile(r"[\u3400-\u9fff]")


def add_name(names, english, chinese):
    if english and chinese and HAN.search(chinese):
        names[english.strip()].add(chinese.strip())


def wegame_names(database):
    names = defaultdict(set)
    with sqlite3.connect(database.resolve().as_uri() + "?mode=ro", uri=True) as connection:
        for table, field in NAME_FIELDS.items():
            rows = connection.execute(
                """SELECT json_extract(base_fields, ?), json_extract(zh_cn_fields, ?)
                   FROM dat_localization WHERE table_name = ?""",
                (f"$.{field}", f"$.{field}", table),
            )
            for english, chinese in rows:
                add_name(names, english, chinese)
        for english, chinese in connection.execute(
            """SELECT json_extract(fields, '$.Text'), json_extract(fields, '$.Text2')
               FROM dat WHERE locale = 'zh-CN' AND table_name = 'words'
               AND json_extract(fields, '$.Wordlist') = 6"""
        ):
            add_name(names, english, chinese)
    return names


def steam_tables(install, tools):
    sys.path.insert(0, str(tools))
    import ggpk2
    import poe2_dat
    import poe2_rows_decode as decoder

    root = install / "Bundles2"
    index = ggpk2.Index((root / "_.index.bin").read_bytes())
    schema = poe2_dat.schema_index(poe2_dat.load_schema(tools / "schema/poe2_schema.json"), 2)

    @lru_cache(maxsize=2)
    def bundle(bundle_id):
        name, size = index.bundles[bundle_id]
        contents = ggpk2.bundle_decompress((root / (name + ".bundle.bin")).read_bytes())
        if len(contents) != size:
            raise ValueError(f"Bundle size mismatch: {name}")
        return contents

    def get_table(table, folder):
        path = f"data/balance/{folder}{table}.datc64"
        bundle_id, offset, length = index.locate(path)
        data = decoder._Dat(bundle(bundle_id)[offset:offset + length])
        columns, width, error = decoder.schema_layout(schema[table])
        if error or width != data.row_size:
            raise ValueError(f"Schema does not match {path}: {error or (width, data.row_size)}")
        return data, {column["key"]: column for column in columns}

    def rows(table, fields, folder=""):
        data, columns = get_table(table, folder)
        for row in range(data.rows):
            yield [decoder._cell(data, columns[field], row, {}) for field in fields]

    def stat_files():
        files = [path for path in index.paths()
                 if path.lower().startswith("data/statdescriptions/") and path.lower().endswith(".csd")]
        for path in sorted(files, key=lambda path: index.locate(path)[0]):
            bundle_id, offset, length = index.locate(path)
            yield bundle(bundle_id)[offset:offset + length]

    return rows, stat_files


def steam_names(install, tools):
    rows, _ = steam_tables(install, tools)

    def rows_by_id(table, field, folder=""):
        by_id = defaultdict(set)
        for key, name in rows(table, ("Id", field), folder):
            if key and name:
                by_id[key].add(name)
        return by_id

    names = defaultdict(set)
    for table, field in NAME_FIELDS.items():
        english = rows_by_id(table, field)
        chinese = rows_by_id(table, field, "traditional chinese/")
        for key in english.keys() & chinese.keys():
            if len(english[key]) == len(chinese[key]) == 1:
                add_name(names, next(iter(english[key])), next(iter(chinese[key])))
    for wordlist, english, chinese in rows("words", ("Wordlist", "Text", "Text2"), "traditional chinese/"):
        if wordlist == 6:
            add_name(names, english, chinese)
    return names


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--wegame-db", required=True, type=Path)
    parser.add_argument("--steam-client", required=True, type=Path)
    parser.add_argument("--tools", required=True, type=Path)
    parser.add_argument("--filterblade-bases", type=Path, help="Also rebuild the PoE2 tooltip translations")
    parser.add_argument("--bonus-item-info", type=Path, help="FilterBlade's published PoE2 bonusItemInfo.json")
    args = parser.parse_args()
    simplified = wegame_names(args.wegame_db)
    traditional = steam_names(args.steam_client, args.tools.resolve())
    entries = {}
    for key in sorted(simplified.keys() | traditional.keys()):
        values = [next(iter(names[key])) if len(names[key]) == 1 else None
                  for names in (simplified, traditional)]
        if any(values):
            entries[key] = values
    if entries.get("Waystone (Tier 15)") != ["引路石（ 15 阶）", "換界石（階級 15）"]:
        raise ValueError("PoE2 locale check failed for Waystone (Tier 15)")
    output = Path(__file__).resolve().parents[1] / "extension" / "poe2-terms.js"
    with output.open("w", encoding="utf-8", newline="\n") as stream:
        stream.write("// Generated by scripts/build-poe2-terms.py. Columns are zh-CN and zh-TW.\n")
        stream.write("globalThis.FilterBladeZhPoe2Terms = {\n")
        for key, values in entries.items():
            stream.write(f"  [{json.dumps(key, ensure_ascii=False)}]: {json.dumps(values, ensure_ascii=False)},\n")
        stream.write("};\n")
    print(f"{len(entries)} names, {sum(bool(v[0]) for v in entries.values())} zh-CN, "
          f"{sum(bool(v[1]) for v in entries.values())} zh-TW")
    if args.filterblade_bases:
        from poe2_effects import build
        build(args.wegame_db, steam_tables(args.steam_client, args.tools.resolve()),
              args.filterblade_bases, entries, args.bonus_item_info)


if __name__ == "__main__":
    main()
