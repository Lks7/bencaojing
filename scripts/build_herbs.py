"""Convert Bencaodian open herb data (CC BY-SA 4.0) into the app's herb dataset.

Source: https://bencaodian.org/data/v1/herbs.json
Attribution: Bencaodian Editorial / 本草典编辑部, CC BY-SA 4.0
Usage: python scripts/build_herbs.py [path-or-url-to-herbs.json]
"""

import json
import re
import sys
import urllib.request
from collections import Counter
from pathlib import Path

SOURCE_URL = "https://bencaodian.org/data/v1/herbs.json"
ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "src" / "data" / "herbs.json"
CACHE = ROOT / "scripts" / "herbs-source.json"

NATURE = {
    "neutral": "平",
    "warm": "温",
    "hot": "热",
    "cool": "凉",
    "cold": "寒",
    "slightly_warm": "微温",
    "slightly_cold": "微寒",
    "very_cold": "大寒",
}
NATURE_GROUP = {
    "neutral": "平",
    "warm": "温热",
    "hot": "温热",
    "slightly_warm": "温热",
    "cool": "寒凉",
    "cold": "寒凉",
    "slightly_cold": "寒凉",
    "very_cold": "寒凉",
}
FLAVOR = {
    "sweet": "甘",
    "bitter": "苦",
    "pungent": "辛",
    "acrid": "辛",
    "sour": "酸",
    "salty": "咸",
    "bland": "淡",
    "astringent": "涩",
    "slightly_bitter": "微苦",
    "slightly bitter": "微苦",
    "slightly_sweet": "微甘",
}
CLASSIC_SOURCE = {
    "shen_nong_ben_cao_jing": "《神农本草经》",
    "ben_cao_gang_mu": "《本草纲目》",
    "tai_ping_hui_min_he_ji_ju_fang": "《太平惠民和剂局方》",
    "shang_han_lun": "《伤寒论》",
    "wen_bing_tiao_bian": "《温病条辨》",
    "yao_xing_lun": "《药性论》",
    "kai_bao_ben_cao": "《开宝本草》",
    "ben_cao_bei_yao": "《本草备要》",
    "ming_yi_bie_lu": "《名医别录》",
    "qian_jin_yi_fang": "《千金翼方》",
    "ben_cao_jing_ji_zhu": "《本草经集注》",
    "jin_gui_yao_lue": "《金匮要略》",
    "xiao_er_yao_zheng_zhi_jue": "《小儿药证直诀》",
    "ben_cao_shi_yi": "《本草拾遗》",
    "ri_hua_zi_ben_cao": "《日华子本草》",
    "yi_xue_ru_men": "《医学入门》",
    "ben_cao_zheng": "《本草正》",
    "de_pei_ben_cao": "《得配本草》",
}
PREGNANCY = {
    "no_data": "",
    "avoid": "孕妇慎用／忌用",
    "contraindicated": "孕妇禁用",
    "caution": "孕妇慎用",
    "use_with_caution": "孕妇慎用",
    "likely_safe": "孕妇可在医师指导下使用",
}


def load_source(arg: str | None) -> list[dict]:
    if arg and arg.startswith("http"):
        with urllib.request.urlopen(arg, timeout=60) as r:
            data = json.load(r)
        CACHE.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
        return data
    path = Path(arg) if arg else CACHE
    if path.exists():
        return json.loads(path.read_text(encoding="utf-8"))
    print("no local copy, downloading", SOURCE_URL)
    return load_source(SOURCE_URL)


def meridians(description: str) -> list[str]:
    m = re.search(r"归([^。；;]{1,40}?)经", description)
    if not m:
        return []
    parts = re.split(r"[、,，/及和与]", m.group(1))
    known = {"心", "肝", "脾", "肺", "肾", "胃", "胆", "大肠", "小肠", "膀胱", "三焦", "心包", "心包络"}
    result = []
    for raw in parts:
        v = raw.strip().replace("经", "")
        if v in known and v not in result:
            result.append(v)
    return result


def uniq(items) -> list[str]:
    seen, out = set(), []
    for x in items:
        if x and x not in seen:
            seen.add(x)
            out.append(x)
    return out


def convert(raw: list[dict]) -> list[dict]:
    herbs = []
    for h in raw:
        actions = [a.get("zh", "") for a in h.get("actions", []) if a.get("zh")]
        indications = [a.get("zh", "") for a in h.get("indications", []) if a.get("zh")]
        dose = h.get("dosage_range") or {}
        lo, hi, unit = dose.get("min"), dose.get("max"), dose.get("unit", "g")
        dosage = f"{lo}–{hi} {unit}" if lo is not None and hi is not None else ""
        refs = h.get("classical_references") or []
        ref = refs[0] if refs else {}
        pharma = (h.get("pharmacology") or {}).get("summary") or {}
        constituents = [
            c.get("name_zh", "") for c in (h.get("pharmacology") or {}).get("active_constituents", [])[:6]
            if c.get("name_zh")
        ]
        preg = h.get("pregnancy") or {}
        pregnancy = PREGNANCY.get(preg.get("category", ""), preg.get("note_zh", "") or "")
        herbs.append({
            "key": h["key"],
            "name": h["name_zh"],
            "pinyin": h.get("name_pinyin", ""),
            "english": h.get("name_en", ""),
            "latin": h.get("name_latin", ""),
            "category": h.get("category", "其他"),
            "nature": NATURE.get(h.get("nature", ""), "平"),
            "natureGroup": NATURE_GROUP.get(h.get("nature", ""), "平"),
            "flavors": uniq(FLAVOR.get(f, f) for f in h.get("flavors", [])),
            "meridians": meridians(h.get("description_zh", "")),
            "actions": actions,
            "indications": indications,
            "dosage": dosage,
            "dosageNote": dose.get("notes", "") or "",
            "contraindications": h.get("contraindications_zh", "") or "",
            "safety": h.get("safety_notes_zh", "") or "",
            "pregnancy": pregnancy,
            "description": h.get("description_zh", "") or "",
            "processing": [
                {"name": p.get("name", ""), "method": p.get("method", ""), "effect": p.get("effect", "")}
                for p in h.get("processing_methods", [])
            ],
            "classic": ref.get("passage", "") or "",
            "classicSource": CLASSIC_SOURCE.get(ref.get("text_key", ""), ref.get("text_key", "") or ""),
            "pharmacology": pharma.get("zh", "") or "",
            "constituents": uniq(constituents),
        })
    herbs.sort(key=lambda x: (x["category"], x["pinyin"]))
    return herbs


def main():
    raw = load_source(sys.argv[1] if len(sys.argv) > 1 else None)
    herbs = convert(raw)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(herbs, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"wrote {len(herbs)} herbs -> {OUT} ({OUT.stat().st_size} bytes)")
    print("categories:", len(Counter(h["category"] for h in herbs)))
    print("with meridians:", sum(1 for h in herbs if h["meridians"]))
    print("with actions:", sum(1 for h in herbs if h["actions"]))


if __name__ == "__main__":
    main()
