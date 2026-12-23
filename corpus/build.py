"""Rebuild the ranking index from CLoT-Oogiri-GO, without publishing the works.

Python 3.10+, standard library. See README.md for the two pinned input files.
Only extracts counts and pointers. No images or responses go into the CSV.
"""
import argparse
from collections import Counter, defaultdict
import csv
import hashlib
import io
import json
from pathlib import Path
from zipfile import ZipFile

REVISION = "fba5d22bce03dcea8d9ebfbe763de6d06bd5fe40"
JSON_SHA = "017c2e7f97897dbc793401f520c467ff164396845ea97fc23015e65a63cb4013"
ZIP_SHA = "590872aae59442d7294c016f63ee88f8144a677388a573544f09c087d79bbcbc"
HERE = Path(__file__).resolve().parent
FIELDS = "image_id,task,distinct_answers,top_stars,top_lines,zip_offset,compressed_bytes,crc32".split(",")


def verify(path, sha):
    hasher = hashlib.sha256()
    with path.open("rb") as fh:
        for block in iter(lambda: fh.read(2**20), b""):
            hasher.update(block)
    if hasher.hexdigest() != sha:
        raise ValueError(f"{path.name} does not match revision {REVISION}")


def rank(lines):
    ratings = defaultdict(dict)
    labels = defaultdict(set)
    counts = Counter()
    for line, raw in enumerate(lines, start=1):
        row = json.loads(raw)
        counts["source_rows"] += 1
        key = str(row["image"])
        if not key.isascii() or not key.isdecimal():
            raise ValueError(f"bad image id at {line}")
        value = row["text"].strip()
        if not value:
            counts["empty"] += 1
            continue
        score = int(str(row["star"]).replace(",", ""))
        labels[key].add(row["type"])
        previous = ratings[key].get(value)
        if previous:
            counts["repeats"] += 1
        # One vote total per distinct answer. Retain the highest observation,
        # then the earliest line in case of an exact tie. Do not add totals.
        if previous is None or score > previous[0]:
            ratings[key][value] = score, line
    counts["source_ids"] = len(ratings)
    result = []
    for key, answers in ratings.items():
        if len(answers) < 2:
            counts["under_two"] += 1
            continue
        best = max(score for score, _ in answers.values())
        winners = sorted(line for score, line in answers.values() if score == best)
        kind = next(iter(labels[key])) if len(labels[key]) == 1 else "mixed"
        counts[kind] += 1
        counts["ties" if len(winners) > 1 else "solo"] += 1
        counts["winners"] += len(winners)
        counts["compared"] += len(answers)
        result.append((key, kind, len(answers), best, winners))
    result.sort(key=lambda x: (-x[3], int(x[0])))
    return result, counts


def make_csv(result, archive, check_images=True):
    output = io.StringIO()
    writer = csv.writer(output, lineterminator="\n")
    writer.writerow(FIELDS)
    for key, kind, num, score, winners in result:
        info = archive.getinfo(f"images/{key}.jpg")
        if info.compress_type not in (0, 8) or not (0 < info.file_size <= 8_000_000):
            raise ValueError(f"bad image entry {key}")
        if check_images:
            # ZipFile verifies the CRC while reading. No extraction to disk.
            data = archive.read(info)
            if not data.startswith((b"\xff\xd8", b"\x89PNG", b"GIF8", b"RIFF")):
                raise ValueError(f"unknown encoding for image {key}")
        writer.writerow([key, kind, num, score, "|".join(map(str, winners)),
                         info.header_offset, info.compress_size, f"{info.CRC:08x}"])
    return output.getvalue()


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("folder", type=Path, help="folder containing jp.jsonl and images.zip")
    p.add_argument("--write", action="store_true", help="regenerate the public index")
    args = p.parse_args()
    src, zip_path = (args.folder / n for n in ("jp.jsonl", "images.zip"))
    verify(src, JSON_SHA)
    verify(zip_path, ZIP_SHA)
    with src.open(encoding="utf-8") as f:
        picks, counts = rank(f)
    with ZipFile(zip_path) as z:
        data = make_csv(picks, z)
    index = HERE / "pairs.csv"
    if args.write:
        index.write_bytes(data.encode("utf-8"))
    if index.read_text(encoding="utf-8") != data:
        raise SystemExit("pairs.csv differs from rebuilt data")
    print(json.dumps(dict(counts, indexed=len(picks)), indent=2, sort_keys=True))


if __name__ == "__main__":
    main()
