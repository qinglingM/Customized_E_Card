"""Synchronize redistributable Chinese and English fonts as immutable webfont versions."""

from argparse import ArgumentParser
from collections import Counter
from datetime import datetime, timezone
from hashlib import sha256
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from tarfile import TarError
from zipfile import BadZipFile
import fcntl
import json
import re
import string
import unicodedata

from fontTools import subset
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.ttLib import TTFont, TTLibError
from fontTools.ttLib.tables.otBase import OTLOffsetOverflowError

from font_sources import (ChineseWebfontSource, Fontsource, GoogleDeveloperSource,
                          GoogleGitHubSource, HttpCache, LocalSource, MaokenSource,
                          OpenFontBundle, SourceUnavailable, WindfontsSource)

ROOT = Path(__file__).resolve().parents[1]
SAMPLE_LINES = ("生活中的小小仪式感", "Little Rituals", string.ascii_uppercase, string.digits)
LATIN = set(map(ord, string.ascii_letters + string.digits + " "))
SIMPLIFIED = {ord(letter) for row in range(0xB0, 0xD8) for col in range(0xA1, 0xFF)
              for letter in bytes((row, col)).decode("gb2312", errors="ignore")}
TRADITIONAL = {ord(letter) for row in range(0xA4, 0xC7) for col in [*range(0x40, 0x7F), *range(0xA1, 0xFF)]
               for letter in bytes((row, col)).decode("big5", errors="ignore")}
MIN_COVERAGE = 0.95
ASSET_FORMAT = "lr-v2"
OPENFONT_FULL_FACE_MIN_BYTES = 1_000_000
OFL_CLAUSES = (
    "sil open font license", "version 1.1", "preamble", "permission & conditions",
    "neither the font software", "redistributed and/or sold", "reserved font name",
    "termination", "disclaimer",
)
OPENFONT_LICENSES = {
    "OFL-1.0": ("sil open font license version 1.0", "preamble", "permission & conditions",
                "redistributed and sold with any software", "reserved font name", "termination", "disclaimer"),
    "Apache-2.0": ("apache license", "version 2.0, january 2004", "grant of copyright license", "redistribution", "end of terms and conditions"),
    "UFL-1.0": ("ubuntu font licence", "version 1.0", "modified version", "permission & conditions", "termination", "disclaimer"),
    "MIT": ("copyright", "permission is hereby granted, free of charge", "to deal in the software without restriction", "the above copyright notice", "the software is provided"),
    "CC0-1.0": ("cc0 1.0 universal", "statement of purpose", "waiver", "public license fallback", "limitations and disclaimers"),
    "Unlicense": ("this is free and unencumbered software released into the public domain", "for any purpose, commercial or non-commercial", "the software is provided"),
    "Bitstream-Vera": ("bitstream vera fonts copyright", "dejavu changes are in public domain",
                       "arev fonts copyright", "the above copyright and trademark notices",
                       "the font software may be sold as part of a larger software package",
                       "the font software is provided"),
}


class PendingReview(Exception):
    pass


class Rejected(Exception):
    pass


def write_json(path, data):
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    temporary.replace(path)


def read_json(path, default):
    return json.loads(path.read_text(encoding="utf-8")) if path.is_file() else default


def covered(font):
    return {point for point, glyph in (font.getBestCmap() or {}).items() if glyph not in {".notdef", "NULL"}}


def coverage(points):
    return {
        "english": round(len(LATIN & points) / len(LATIN), 4),
        "simplified": round(len(SIMPLIFIED & points) / len(SIMPLIFIED), 4),
        "traditional": round(len(TRADITIONAL & points) / len(TRADITIONAL), 4),
        "codepoints": len(points),
    }


def supported_languages(result, points):
    languages = []
    if max(result["simplified"], result["traditional"]) >= MIN_COVERAGE and set(map(ord, SAMPLE_LINES[0])) <= points:
        languages.append("zh")
    if LATIN <= points:
        languages.append("en")
    return languages


def check_license(files, openfont=False):
    if files.permission and any(value is False for value in files.permission.values()):
        raise Rejected("Source explicitly disallows a required use")
    if not files.license:
        raise PendingReview("Original font license missing or not matched to this family")
    try:
        license_text = files.license.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise PendingReview("Original license could not be decoded") from None
    normalized = " ".join(license_text.casefold().split())
    restrictions = normalized.replace("for any purpose, commercial or non-commercial", "")
    # A package containing extra conditions is not covered by the baseline OFL decision.
    if re.search(r"\b(non[ -]?commercial|personal use only|additional restrictions apply|no redistribution)\b", restrictions):
        raise PendingReview("Original notice contains potentially conflicting restrictions")
    ofl_text = normalized.replace("permission and conditions", "permission & conditions")
    if all(clause in ofl_text for clause in OFL_CLAUSES):
        header = normalized.partition("preamble")[0]
        if "copyright" in header or "©" in header:
            return "OFL-1.1", ()
        if openfont:
            notices = set()
            for parts in files.faces:
                for _, raw in parts:
                    with TTFont(BytesIO(raw), lazy=True, recalcTimestamp=False) as font:
                        holder = font["name"].getDebugName(0)
                    if not holder or not holder.strip():
                        raise PendingReview("OFL copyright notice is missing from the licence and font")
                    notices.add(holder.strip())
            if notices:
                return "OFL-1.1", tuple(sorted(notices))
    if openfont:
        for license_id, clauses in OPENFONT_LICENSES.items():
            if all(clause in normalized for clause in clauses):
                return license_id, ()
    raise PendingReview("Original license text is incomplete or unrecognized")


def slug(text):
    result = re.sub(r"[^a-z0-9]+", "-", unicodedata.normalize("NFKD", text).casefold()).strip("-")[:60].strip("-")
    return result or "family-" + sha256(text.encode()).hexdigest()[:12]


def names_from(font):
    table = font["name"]
    family = table.getDebugName(16) or table.getDebugName(1)
    names = [family] if family else []
    for record in table.names:
        if record.nameID in {1, 16, 21}:
            try:
                value = record.toUnicode().strip()
            except UnicodeError:
                continue
            if value and value not in names:
                names.append(value)
    return names


STYLE_TAGS = {
    "Minimal": r"sans|grotesk|gothic|黑|modern|modernist",
    "Elegant": r"serif|song|ming|宋|明朝|elegant",
    "Handwritten": r"brush|hand|script|cursive|kai|cao|楷|草|手写|行书",
    "Cute": r"round|maru|cute|kawaii|圆|萌|可爱|happy|kuaile",
    "Vintage": r"retro|vintage|antique|seal|仿宋|篆|复古|隶",
    "Editorial": r"serif|song|ming|editorial|宋",
    "Artistic": r"display|brush|experimental|artistic|艺术|美术",
    "Oriental": r"song|ming|kai|cao|callig|宋|楷|隶|篆|书法|草|long cang",
    "Pixel": r"pixel|bitmap|像素|ビット",
    "Experimental": r"experimental|glitch|decorative|实验|故障",
}


def classify(names, hints):
    labels = " ".join(names + hints).replace("sans-serif", "sans").replace("sans_serif", "sans").casefold()
    tags = [tag for tag, pattern in STYLE_TAGS.items() if re.search(pattern, labels)]
    return tags or ["Artistic"]


def face_metadata(font):
    os2 = font.get("OS/2")
    embedding = os2.fsType if os2 else 0
    if embedding & (0x0002 | 0x0100 | 0x0200):
        raise PendingReview("Font embeds a restrictive fsType flag")
    axes = {axis.axisTag: {"min": axis.minValue, "default": axis.defaultValue, "max": axis.maxValue}
            for axis in font["fvar"].axes} if "fvar" in font else {}
    weight = os2.usWeightClass if os2 and 1 <= os2.usWeightClass <= 1000 else 400
    weight_axis = axes.get("wght", {"min": weight, "max": weight})
    style = "italic" if (os2 and os2.fsSelection & 1) or font["head"].macStyle & 2 else "normal"
    if (os2 and os2.fsSelection & (1 << 9)) or ("slnt" in axes and axes["slnt"]["default"] != 0):
        style = "oblique"
    return {"style": style, "minWeight": round(weight_axis["min"]), "maxWeight": round(weight_axis["max"]), "axes": axes}


def source_faces(files, openfont=False):
    faces = []
    for parts in files.faces:
        variants, points, sources = [], set(), []
        for filename, raw in parts:
            with TTFont(BytesIO(raw), lazy=False, recalcTimestamp=False) as font:
                cmap = covered(font) - points
                if not cmap:
                    continue
                variants.append(face_metadata(font))
                sources.append((filename, raw, cmap))
                points.update(cmap)
        if not sources:
            continue
        if any(variant != variants[0] for variant in variants[1:]):
            raise PendingReview("Source shards disagree on the weight, style, or axes")
        result = coverage(points)
        languages = supported_languages(result, points)
        if languages or openfont:
            faces.append(({**variants[0], "languages": languages}, result, sources))
    return faces


def ranges(points):
    result = []
    for point in sorted(points):
        if result and result[-1][1] + 1 == point:
            result[-1][1] = point
        else:
            result.append([point, point])
    return result


def rename_font(font, alias):
    name = font["name"]
    replacement = {1: alias, 2: "Regular", 3: alias, 4: alias, 6: alias,
                   16: alias, 17: "Regular", 18: alias, 20: alias, 21: alias,
                   22: "Regular", 25: alias}
    for record in name.names:
        if record.nameID in replacement:
            record.string = replacement[record.nameID]
    if "CFF " in font:
        cff = font["CFF "].cff
        cff.fontNames = [alias for _ in cff.fontNames]
        for top in cff.topDictIndex:
            top.FullName = top.FamilyName = alias


def subset_font(raw, points, alias, path):
    with TTFont(BytesIO(raw), recalcTimestamp=False) as font:
        rename_font(font, alias)
        options = subset.Options()
        options.layout_features = ["*"]
        options.name_IDs = ["*"]
        options.name_legacy = True
        options.name_languages = ["*"]
        if "FFTM" in font:
            del font["FFTM"]
        sub = subset.Subsetter(options=options)
        sub.populate(unicodes=points)
        sub.subset(font)
        font.flavor = "woff2"
        font.save(path)


def version_shards(directory, faces, alias, original_files):
    metadata = []
    used = set()
    for info, stats, sources in sorted(faces, key=lambda item: (item[0]["style"], item[0]["minWeight"])):
        face_key = (info["style"], info["minWeight"], info["maxWeight"])
        if face_key in used:
            continue
        used.add(face_key)
        face = {**info, "coverage": stats, "shards": []}
        for filename, raw, cmap in sources:
            if filename not in original_files:
                latin = sorted(point for point in cmap if point < 0x250)
                other = sorted(point for point in cmap if point >= 0x250)
                first_shard = len(face["shards"])
                try:
                    for points in [latin, *(other[start:start + 1536] for start in range(0, len(other), 1536))]:
                        if not points:
                            continue
                        name = f"{len(metadata)}-{len(face['shards'])}.woff2"
                        subset_font(raw, points, alias, directory / name)
                        face["shards"].append({"file": name, "ranges": ranges(points)})
                    continue
                except OTLOffsetOverflowError:
                    (directory / name).unlink(missing_ok=True)
                    for shard in face["shards"][first_shard:]:
                        (directory / shard["file"]).unlink()
                    del face["shards"][first_shard:]
            name = f"{len(metadata)}-{len(face['shards'])}{Path(filename).suffix.lower()}"
            (directory / name).write_bytes(raw)
            face["shards"].append({"file": name, "ranges": ranges(cmap)})
        metadata.append(face)
    return metadata


def write_preview(path, sources, languages):
    opened = [TTFont(BytesIO(raw), recalcTimestamp=False) for _, raw, _ in sources]
    renderers = [(font.getBestCmap(), font.getGlyphSet(), font["head"].unitsPerEm) for font in opened]
    graphics = []
    lines = list(SAMPLE_LINES)
    shown = [row for row in range(len(lines)) if ("zh" if row == 0 else "en") in languages]
    if not shown:
        points = sorted({point for cmap, _, _ in renderers for point in cmap if chr(point).isprintable() and not chr(point).isspace()})
        lines[0] = "".join(map(chr, points[:12]))
        shown = [0]
    top = 27 if len(shown) == 4 else 36 if len(shown) == 1 else 32
    for offset, row in enumerate(shown):
        line = lines[row]
        x = 10
        size = [20, 15, 10, 10][row]
        y = top + offset * 19
        for character in line:
            for cmap, glyphs, em in renderers:
                name = cmap.get(ord(character))
                if not name or name == ".notdef":
                    continue
                glyph = glyphs[name]
                pen = SVGPathPen(glyphs)
                glyph.draw(pen)
                scale = size / em
                if outline := pen.getCommands():
                    graphics.append(f'<path transform="translate({x:.3f} {y}) scale({scale:.7f} {-scale:.7f})" d="{outline}"/>')
                x += glyph.width * scale
                break
    path.write_text('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 264 96" fill="#2a2d26">' + "".join(graphics) + '</svg>', encoding="utf-8")
    for font in opened:
        font.close()


def process(candidate, destination, catalog, current_run):
    files = candidate.load()
    openfont = candidate.source == OpenFontBundle.name
    if not files.faces:
        raise PendingReview("Licensed font binaries unavailable in this source")
    license_id, embedded_notices = check_license(files, openfont)
    inspected = source_faces(files, openfont)
    if not inspected:
        raise Rejected("No face meets English or common Chinese glyph coverage")
    filenames = sorted({filename for face in files.faces for filename, _ in face})
    source_hashes = sorted(sha256(raw).hexdigest() for face in files.faces for _, raw in face)
    fingerprint = sha256("".join(source_hashes).encode()).hexdigest()
    with TTFont(BytesIO(inspected[0][2][0][1]), recalcTimestamp=False) as font:
        source_names = names_from(font)
    names = list(dict.fromkeys(source_names + files.names + [candidate.name]))
    name = names[0]
    font_id = slug(name)
    duplicate = next((entry for entry in catalog.values() if entry.get("fingerprint") == fingerprint), None)
    if duplicate:
        font_id = duplicate["id"]
    if font_id in current_run:
        distinct_id = slug(candidate.name)
        if not openfont or duplicate or distinct_id in current_run:
            return {"status": "duplicate", "id": font_id, "name": name}
        font_id, name = distinct_id, candidate.name
    original_files = set()
    for _, _, sources in inspected:
        for filename, raw, _ in sources:
            if license_id in {"OFL-1.0", "UFL-1.0", "Bitstream-Vera"} or (openfont and len(raw) >= OPENFONT_FULL_FACE_MIN_BYTES):
                original_files.add(filename)
            elif openfont:
                with TTFont(BytesIO(raw), lazy=True, recalcTimestamp=False) as font:
                    if "SVG " in font:
                        original_files.add(filename)
    notice = files.license
    if files.notice:
        notice += b"\n\n" + files.notice
    if embedded_notices:
        notice += ("\n\n" + "\n\n".join(embedded_notices) + "\n").encode()
    if license_id == "Apache-2.0" and any(filename not in original_files for filename in filenames):
        if original_files:
            notice += b"\n\nLittle Rituals modified the subsetted font files for web use by renaming and subsetting them.\n"
        else:
            notice += b"\n\nLittle Rituals modified these font files for web use by renaming and subsetting them.\n"
    # Unmodified large and SVG color faces preserve full glyph coverage without costly subsetting.
    asset_format = ASSET_FORMAT
    if original_files and license_id != "UFL-1.0":
        asset_format = f"{ASSET_FORMAT}-full-face-{OPENFONT_FULL_FACE_MIN_BYTES}"
    version = sha256((asset_format + fingerprint + sha256(notice).hexdigest()).encode()).hexdigest()[:16]
    brand = f"Lr{sha256((font_id + version).encode()).hexdigest()[:18]}"
    family_dir = destination / font_id
    family_dir.mkdir(parents=True, exist_ok=True)
    published = family_dir / version
    tags = classify(names, candidate.tags)
    languages = sorted({lang for face, _, _ in inspected for lang in face["languages"]})
    summary = {"id": font_id, "version": version, "name": name, "names": names,
               "tags": tags, "languages": languages, "license": license_id, "origin": candidate.origin, "fingerprint": fingerprint}
    if not published.exists():
        with TemporaryDirectory(prefix=".building-", dir=family_dir) as temporary:
            folder = Path(temporary)
            metadata = version_shards(folder, inspected, brand, original_files)
            default_face = min(inspected, key=lambda item: (-len(item[0]["languages"]), item[0]["style"] != "normal", abs(item[0]["minWeight"] - 400)))
            write_preview(folder / "preview.svg", default_face[2], default_face[0]["languages"])
            (folder / "LICENSE.txt").write_bytes(notice)
            write_json(folder / "font.json", {**summary, "faces": metadata, "sourceFiles": filenames,
                                             "sourceRevision": files.revision, "sourceHashes": source_hashes})
            folder.rename(published)
    catalog[font_id] = summary
    current_run.add(font_id)
    return {"status": "approved", **summary,
            "sourceFiles": filenames, "faces": [{**metadata, "coverage": stats} for metadata, stats, _ in inspected]}


def synchronize(destination, report_path, sources):
    destination.mkdir(parents=True, exist_ok=True)
    report_path.parent.mkdir(parents=True, exist_ok=True)
    catalog_path = destination / "catalog.json"
    with (destination / ".sync.lock").open("w") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        published = {font["id"]: font for font in read_json(catalog_path, {"fonts": []})["fonts"]}
        rows, source_states, current_run = [], [], set()
        for source in sources:
            count = 0
            try:
                for candidate in source.discover():
                    count += 1
                    entry = {"source": candidate.source, "candidate": candidate.key, "name": candidate.name, "origin": candidate.origin}
                    try:
                        entry.update(process(candidate, destination, published, current_run))
                    except PendingReview as error:
                        entry.update(status="pending_review", reason=str(error))
                    except Rejected as error:
                        entry.update(status="rejected", reason=str(error))
                    except (SourceUnavailable, TTLibError, ValueError, OSError, KeyError, TarError, BadZipFile) as error:
                        entry.update(status="pending_review", reason=str(error))
                    rows.append(entry)
                source_states.append({"source": source.name, "discovered": count, "status": "completed"})
            except (SourceUnavailable, OSError, ValueError, KeyError, BadZipFile) as error:
                source_states.append({"source": source.name, "discovered": count, "status": "unavailable", "reason": str(error)})
        fonts = sorted(published.values(), key=lambda value: value["name"].casefold())
        inventory = {"schema": 1, "fonts": fonts}
        if inventory != read_json(catalog_path, {"schema": 1, "fonts": []}):
            write_json(catalog_path, inventory)
        status_counts = Counter(row["status"] for row in rows)
        report = {"generatedAt": datetime.now(timezone.utc).isoformat(),
                  "counts": {"discovered": len(rows), "approved": status_counts["approved"],
                             "pendingReview": status_counts["pending_review"], "rejected": status_counts["rejected"],
                             "duplicates": status_counts["duplicate"], "publishedTotal": len(fonts)},
                  "languages": dict(Counter("+".join(sorted(font.get("languages", ["en", "zh"]))) for font in fonts)),
                  "sources": source_states, "candidates": rows, "published": fonts}
        write_json(report_path, report)
        print(json.dumps(report["counts"], ensure_ascii=False))
    return not any(source["status"] == "unavailable" for source in source_states)


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=ROOT / "assets/fonts")
    parser.add_argument("--cache", type=Path, default=ROOT / ".font-sync-cache")
    parser.add_argument("--report", type=Path, default=ROOT / "scripts/font-inventory.json")
    parser.add_argument("--local", type=Path, help="Directory of original font packages with per-family license and source.txt")
    parser.add_argument("--openfont-zip", type=Path, help="OpenFont Manager ZIP downloaded with licence texts")
    adapters = {adapter.name: adapter for adapter in [GoogleGitHubSource, Fontsource, GoogleDeveloperSource,
                                                        WindfontsSource, ChineseWebfontSource, MaokenSource]}
    parser.add_argument("--source", action="append", choices=[*adapters, "local"], help="Repeat to run a subset of adapters")
    args = parser.parse_args()
    http = HttpCache(args.cache)
    selected = args.source or ([] if args.openfont_zip and not args.local else [*adapters, *(["local"] if args.local else [])])
    if "local" in selected and not args.local:
        parser.error("--source local requires --local")
    sources = [LocalSource(args.local) if name == "local" else adapters[name](http) for name in selected]
    if args.openfont_zip:
        sources.append(OpenFontBundle(args.openfont_zip))
    try:
        return 0 if synchronize(args.output, args.report, sources) else 1
    except BlockingIOError:
        parser.exit(1, "Another font sync is already running.\n")


if __name__ == "__main__":
    raise SystemExit(main())
