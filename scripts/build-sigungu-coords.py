#!/usr/bin/env python3
"""
src/lib/config/sigungu-coords.ts 생성 스크립트 (개발용 1회성/갱신용).

입력 (공개 데이터, 임의 좌표 없음)
1) 행정안전부 법정동코드 전체자료 — code.go.kr 코드 전체 다운로드
   https://www.code.go.kr/etc/codeFullDown.do?codeseId=00002  (zip 안의 txt, cp949)
   → 존재하는 시군구(5자리 코드, 이름, 시도) 목록
2) 시군구 경계 폴리곤 — 공개 행정동 경계 저장소(admdongkor)의 시점별 시군구 parquet
   https://raw.githubusercontent.com/vuski/admdongkor/master/parquet/sgg_YYYYMMDD.parquet
   (KGD2002 / Unified CS, EPSG:5178) → 가장 넓은 폴리곤의 면적중심을 WGS84로 변환

필요 패키지: pip install pyarrow shapely pyproj

사용법:
    python3 scripts/build-sigungu-coords.py 20261001 > /tmp/out.ts
    # 내용을 확인한 뒤 src/lib/config/sigungu-coords.ts 로 옮긴다.

주의: 일반구가 있는 13개 시(수원·성남·안양·부천·안산·고양·용인·화성·청주·천안·포항·창원·전주)는
경계 파일에 상위 시 폴리곤이 없어, 산하 구 폴리곤의 면적가중 중심으로 상위 시 좌표를 만든다.
"""
import io
import json
import sys
import zipfile
import urllib.request

import pyarrow.parquet as pq
from pyproj import Transformer
from shapely import wkb

CODE_ZIP_URL = "https://www.code.go.kr/etc/codeFullDown.do?codeseId=00002"
# 시도와 이름이 같은 단일 시(법정동코드상 "세종특별자치시"만 있는 곳)는 화면용 이름을 짧게 둔다.
NAME_OVERRIDES = {"36110": "세종시"}
SGG_PARQUET_URL = "https://raw.githubusercontent.com/vuski/admdongkor/master/parquet/sgg_{date}.parquet"


def read_sigungu_list() -> list[dict]:
    data = urllib.request.urlopen(CODE_ZIP_URL, timeout=60).read()
    archive = zipfile.ZipFile(io.BytesIO(data))
    name = next(n for n in archive.namelist() if n.endswith(".txt"))
    text = archive.read(name).decode("cp949")

    entries: list[dict] = []
    for line in text.splitlines()[1:]:
        parts = line.split("\t")
        if len(parts) < 3:
            continue
        code, full_name, flag = parts[0].strip(), parts[1].strip(), parts[2].strip()
        if len(code) != 10 or not code.endswith("00000") or code[2:5] == "000":
            continue
        if flag != "존재":
            continue
        tokens = full_name.split()
        short = code[:5]
        entries.append(
            {
                "code": short,
                "name": NAME_OVERRIDES.get(short, " ".join(tokens[1:]) or tokens[0]),
                "sido": tokens[0],
            }
        )
    return entries


def main() -> None:
    date = sys.argv[1] if len(sys.argv) > 1 else "20261001"
    entries = read_sigungu_list()

    raw = urllib.request.urlopen(SGG_PARQUET_URL.format(date=date), timeout=120).read()
    table = pq.read_table(io.BytesIO(raw)).to_pydict()
    geometry = {cd: wkb.loads(g) for cd, g in zip(table["sggcd"], table["geom"])}
    transformer = Transformer.from_crs("EPSG:5178", "EPSG:4326", always_xy=True)

    def main_polygon(geom):
        parts = list(geom.geoms) if geom.geom_type.startswith("Multi") else [geom]
        return max(parts, key=lambda part: part.area)

    for entry in entries:
        geom = geometry.get(entry["code"])
        if geom is None:
            entry["lat"] = entry["lng"] = None
            continue
        center = main_polygon(geom).centroid
        lng, lat = transformer.transform(center.x, center.y)
        entry["lat"], entry["lng"] = round(lat, 6), round(lng, 6)

    for entry in entries:
        if entry["lat"] is not None:
            continue
        children = [e for e in entries if e["name"].startswith(entry["name"] + " ") and e["code"] in geometry]
        if not children:
            raise SystemExit(f"좌표를 만들 수 없는 시군구: {entry['code']} {entry['name']}")
        polygons = [main_polygon(geometry[c["code"]]) for c in children]
        total = sum(p.area for p in polygons)
        x = sum(p.centroid.x * p.area for p in polygons) / total
        y = sum(p.centroid.y * p.area for p in polygons) / total
        lng, lat = transformer.transform(x, y)
        entry["lat"], entry["lng"] = round(lat, 6), round(lng, 6)

    entries.sort(key=lambda e: e["code"])
    for entry in entries:
        print(
            f'  {{ code: "{entry["code"]}", name: "{entry["name"]}", sido: "{entry["sido"]}", '
            f'lat: {entry["lat"]}, lng: {entry["lng"]} }},'
        )
    print(f"// total: {len(entries)}", file=sys.stderr)
    print(json.dumps({"count": len(entries)}, ensure_ascii=False), file=sys.stderr)


if __name__ == "__main__":
    main()
