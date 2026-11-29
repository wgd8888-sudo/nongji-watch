import { describe, expect, it } from "vitest";
import {
  bdcrdRings,
  buildFarmlandParcels,
  edgeDistanceM,
  ringToRingDistance,
  epsg5179ToWgs84,
  FarmmapParcelSource,
  interpretJimokCode,
  jibunOfLnm,
  parseFarmmapPayload,
  polygonAreaM2,
  wgs84ToEpsg5179,
  type FarmmapItem,
} from "../adapters/land-farmmap";

/**
 * 팜맵 조회 서비스 실제 응답(2026-11-30 실호출) 기반 픽스처.
 * - 반경 조회: 경계 없음(PNU·지번·판독만)
 * - 상세 조회: fmapBdcrd(MultiPolygon, EPSG:5179)
 * - 결과 없음·오류는 type=json 이어도 XML(또는 JSON 오류 봉투)로 온다.
 */
const AREA_JSON = JSON.stringify({
  response: {
    header: { resultCode: "0", resultMsg: "NORMAL_SERVICE" },
    body: {
      items: {
        item: [
          {
            fmapInnb: "437502533000623",
            vdptYr: "2020-09-01",
            pnuLnmCd: "4375025330103790002",
            lglEmdCd: "43750253",
            lglEmdNm: "덕산읍",
            lnm: "379-2답",
            intprCd: "01",
            intprNm: "논",
          },
          {
            fmapInnb: "437502533000624",
            vdptYr: "2020-09-01",
            pnuLnmCd: "4375025330103710000",
            lglEmdCd: "43750253",
            lglEmdNm: "덕산읍",
            lnm: "371답",
            intprCd: "02",
            intprNm: "밭",
          },
        ],
      },
      numOfRows: 100,
      pageNo: 1,
      type: "json",
      totalCount: 2,
    },
  },
});

const NODATA_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<response>
    <header>
        <resultCode>3</resultCode>
        <resultMsg>NODATA_ERROR</resultMsg>
    </header>
</response>`;

const PARAM_ERROR_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<response>
    <header>
        <resultCode>11</resultCode>
        <resultMsg>NO_MANDATORY_REQUEST_PARAMETERS_ERROR</resultMsg>
    </header>
</response>`;

const AUTH_ERROR_JSON = JSON.stringify({
  OpenAPI_ServiceResponse: {
    cmmMsgHeader: {
      errMsg: "SERVICE_KEY_IS_NOT_REGISTERED_ERROR",
      returnAuthMsg: "등록되지 않은 서비스키",
      returnReasonCode: "30",
    },
  },
});

/** 100m × 100m 정사각형(경계 거리 계산 검증용) */
const SQUARE_RING = [
  [1000000, 1800000],
  [1000100, 1800000],
  [1000100, 1800100],
  [1000000, 1800100],
  [1000000, 1800000],
];

function detailJson(id: string, ring: [number, number][]): string {
  return JSON.stringify({
    response: {
      header: { resultCode: "0", resultMsg: "NORMAL_SERVICE" },
      body: {
        items: {
          item: [
            {
              fmapInnb: id,
              fmapBdcrd: {
                crs: { type: "name", properties: { name: "EPSG:5179" } },
                coordinates: [[[...ring]]],
                type: "MultiPolygon",
              },
              vdptYr: "2020-09-01",
              pnuLnmCd: "4375025330103790002",
              lglEmdNm: "덕산읍",
              lnm: "379-2답",
              intprCd: "01",
              intprNm: "논",
            },
          ],
        },
        type: "json",
        totalCount: 0,
      },
    },
  });
}

function item(overrides: Partial<FarmmapItem>): FarmmapItem {
  return {
    fmapInnb: "x",
    pnuLnmCd: "4375025330103790001",
    lglEmdNm: "덕산읍",
    lnm: "379-1답",
    intprCd: "02",
    intprNm: "밭",
    ...overrides,
  };
}

describe("팜맵 응답 파싱 (JSON/XML 분기)", () => {
  it("정상 JSON 응답에서 PNU·지번·판독을 꺼낸다", () => {
    const parsed = parseFarmmapPayload(AREA_JSON);
    expect(parsed.format).toBe("json");
    expect(parsed.resultCode).toBe("0");
    expect(parsed.error).toBeNull();
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items[0].pnuLnmCd).toBe("4375025330103790002");
    expect(parsed.items[1].intprNm).toBe("밭");
    expect(parsed.totalCount).toBe(2);
  });

  it("결과 없음(resultCode 3)은 XML 로 와도 오류가 아니다", () => {
    const parsed = parseFarmmapPayload(NODATA_XML);
    expect(parsed.format).toBe("xml");
    expect(parsed.resultCode).toBe("3");
    expect(parsed.items).toEqual([]);
    expect(parsed.error).toBeNull();
  });

  it("필수값 누락 XML 은 오류로 표시한다", () => {
    const parsed = parseFarmmapPayload(PARAM_ERROR_XML);
    expect(parsed.resultCode).toBe("11");
    expect(parsed.error).toContain("11");
  });

  it("키 미등록(JSON 오류 봉투)도 오류로 표시한다", () => {
    const parsed = parseFarmmapPayload(AUTH_ERROR_JSON);
    expect(parsed.resultCode).toBe("30");
    expect(parsed.error).toContain("30");
    expect(parsed.items).toEqual([]);
  });

  it("item 이 배열이 아니라 단일 객체여도 1건으로 읽는다", () => {
    const parsed = parseFarmmapPayload(
      JSON.stringify({ response: { header: { resultCode: "0" }, body: { items: { item: { pnuLnmCd: "1" } } } } }),
    );
    expect(parsed.items).toHaveLength(1);
  });

  it("빈 응답은 파싱 실패로 처리한다", () => {
    expect(parseFarmmapPayload("").error).not.toBeNull();
    expect(parseFarmmapPayload("not json").error).not.toBeNull();
  });
});

describe("판독코드 정규화", () => {
  it("01논→답, 02밭→전, 03과수→과, 04시설은 제외", () => {
    expect(interpretJimokCode("01", "논")).toBe("답");
    expect(interpretJimokCode("02", "밭")).toBe("전");
    expect(interpretJimokCode("03", "과수")).toBe("과");
    expect(interpretJimokCode("04", "시설")).toBeNull();
  });

  it("코드가 비어 있으면 판독명으로 판정한다", () => {
    expect(interpretJimokCode("", "밭")).toBe("전");
    expect(interpretJimokCode(null, "과수원")).toBe("과");
    expect(interpretJimokCode("", "기타")).toBeNull();
  });

  it("지번 문자열에서 판독 글자를 떼어낸다", () => {
    expect(jibunOfLnm("379-2답")).toBe("379-2");
    expect(jibunOfLnm("106-2답")).toBe("106-2");
    expect(jibunOfLnm(undefined)).toBe("");
  });
});

describe("좌표 변환 (WGS84 ↔ EPSG:5179)", () => {
  it("서울시청 좌표가 알려진 EPSG:5179 값과 일치한다", () => {
    const { x, y } = wgs84ToEpsg5179(37.5665, 126.978);
    expect(Math.abs(x - 953901.2)).toBeLessThan(2);
    expect(Math.abs(y - 1952032.1)).toBeLessThan(2);
  });

  it("진천 덕산읍 용몽리 379 좌표가 실측값과 일치한다", () => {
    // 실호출로 확인한 대응: (36.910403, 127.516457) → (1001466.037, 1879118.321)
    const { x, y } = wgs84ToEpsg5179(36.910403, 127.516457);
    expect(Math.abs(x - 1001466.037)).toBeLessThan(1);
    expect(Math.abs(y - 1879118.321)).toBeLessThan(1);
  });

  it("역변환 왕복 오차가 1m 이내다", () => {
    const point = wgs84ToEpsg5179(36.9103965886257, 127.516512512898);
    const back = epsg5179ToWgs84(point.x, point.y);
    const again = wgs84ToEpsg5179(back.lat, back.lng);
    expect(Math.hypot(again.x - point.x, again.y - point.y)).toBeLessThan(1);
  });
});

describe("경계 좌표 계산", () => {
  it("MultiPolygon 좌표를 링으로 읽는다", () => {
    const rings = bdcrdRings({ type: "MultiPolygon", coordinates: [[SQUARE_RING]] });
    expect(rings).toHaveLength(1);
    expect(rings[0]).toHaveLength(5);
  });

  it("100m 정사각형 면적은 10,000㎡ 다", () => {
    const rings = bdcrdRings({ type: "MultiPolygon", coordinates: [[SQUARE_RING]] });
    expect(polygonAreaM2(rings)).toBeCloseTo(10000, 0);
  });

  it("점에서 경계까지 최단거리를 계산한다", () => {
    const rings = bdcrdRings({ type: "MultiPolygon", coordinates: [[SQUARE_RING]] });
    expect(edgeDistanceM(rings, 1000050, 1800050)).toBeCloseTo(50, 3);
    expect(edgeDistanceM(rings, 1000000, 1800050)).toBeCloseTo(0, 3);
    expect(edgeDistanceM(rings, 1000050, 1800200)).toBeCloseTo(100, 3);
  });
});

describe("경계 사이 거리", () => {
  const square = (x: number, y: number, size = 100) => [
    [
      [x, y],
      [x + size, y],
      [x + size, y + size],
      [x, y + size],
      [x, y],
    ] as [number, number][],
  ];

  it("맞닿은 필지는 0m, 떨어진 필지는 경계 간격을 잰다", () => {
    const a = square(1000000, 1800000);
    expect(ringToRingDistance(a, square(1000100, 1800000))).toBeCloseTo(0, 3);
    expect(ringToRingDistance(a, square(1000113, 1800000))).toBeCloseTo(13, 3);
    expect(ringToRingDistance(a, square(1000200, 1800200))).toBeGreaterThan(100);
  });
});

describe("필지 목록 만들기", () => {
  const center = { x: 1000000, y: 1800000 };
  const square = { type: "MultiPolygon", coordinates: [[SQUARE_RING]] };

  it("자기 필지·시설 판독은 제외하고 거리순으로 정렬한다", () => {
    const parcels = buildFarmlandParcels({
      items: [
        item({ fmapInnb: "a", pnuLnmCd: "4375025330103790000", intprCd: "02" }), // 자기 필지
        item({ fmapInnb: "b", pnuLnmCd: "4375025330103790009", intprCd: "04", intprNm: "시설" }),
        item({ fmapInnb: "c", pnuLnmCd: "4375025330103790002", intprCd: "01", lnm: "379-2답" }),
        item({ fmapInnb: "d", pnuLnmCd: "4375025330103790003", intprCd: "02", lnm: "379-3답" }),
      ],
      details: new Map([
        ["c", { fmapInnb: "c", fmapBdcrd: square }],
        [
          "d",
          {
            fmapInnb: "d",
            fmapBdcrd: {
              type: "MultiPolygon",
              coordinates: [
                [
                  [
                    [1000200, 1800000],
                    [1000300, 1800000],
                    [1000300, 1800100],
                    [1000200, 1800100],
                    [1000200, 1800000],
                  ],
                ],
              ],
            },
          },
        ],
      ]),
      center,
      radiusM: 30,
      ownPnu: "4375025330103790000",
      fallbackLegalDongName: "덕산읍",
    });

    // 379-2(거리 0)만 반경 30m 안. 379-3 은 경계 200m 라 제외.
    expect(parcels).toHaveLength(1);
    expect(parcels[0].pnu).toBe("4375025330103790002");
    expect(parcels[0].jimok).toBe("답");
    expect(parcels[0].jibun).toBe("379-2");
    expect(parcels[0].areaM2).toBeCloseTo(10000, 0);
    expect(parcels[0].distanceM).toBeCloseTo(0, 1);
    expect(typeof parcels[0].lat).toBe("number");
    expect(typeof parcels[0].lng).toBe("number");
  });

  it("자기 필지 경계를 알면 경계↔경계 거리로 인접을 판정한다", () => {
    const parcelRing = [
      [
        [1000100, 1800000],
        [1000200, 1800000],
        [1000200, 1800100],
        [1000100, 1800100],
        [1000100, 1800000],
      ] as [number, number][],
    ];
    const parcels = buildFarmlandParcels({
      items: [item({ fmapInnb: "f", pnuLnmCd: "4375025330103790008", intprCd: "01", lnm: "379-8답" })],
      details: new Map([["f", { fmapInnb: "f", fmapBdcrd: { type: "MultiPolygon", coordinates: [parcelRing] } }]]),
      center: { x: 1000000, y: 1800000 },
      radiusM: 30,
      ownPnu: null,
      // 자기 필지는 (1000050~1000100) 구간 — 이웃 경계와 맞닿아 0m
      originRings: [
        [
          [1000000, 1800050],
          [1000100, 1800050],
          [1000100, 1800150],
          [1000000, 1800150],
          [1000000, 1800050],
        ] as [number, number][],
      ],
      fallbackLegalDongName: "덕산읍",
    });
    expect(parcels).toHaveLength(1);
    expect(parcels[0].distanceM).toBeCloseTo(0, 1);
  });

  it("같은 PNU 가 밭·시설로 중복 오면 전·답·과 판독을 먼저 채택한다", () => {
    const parcels = buildFarmlandParcels({
      items: [
        item({ fmapInnb: "b1", pnuLnmCd: "4375025330103700004", intprCd: "02", lnm: "370-4답" }),
        item({ fmapInnb: "b2", pnuLnmCd: "4375025330103700004", intprCd: "04", lnm: "370-4답" }),
      ],
      details: new Map([
        ["b1", { fmapInnb: "b1", fmapBdcrd: square }],
        ["b2", { fmapInnb: "b2", fmapBdcrd: square }],
      ]),
      center,
      radiusM: 30,
      ownPnu: null,
      fallbackLegalDongName: "덕산읍",
    });
    expect(parcels).toHaveLength(1);
    expect(parcels[0].jimok).toBe("전");
  });

  it("경계를 못 받아도 반경 내 후보는 남기고 거리는 반경으로 둔다", () => {
    const parcels = buildFarmlandParcels({
      items: [item({ fmapInnb: "e", pnuLnmCd: "4375025330103790007", intprCd: "03", lnm: "379-7과" })],
      details: new Map(),
      center,
      radiusM: 30,
      ownPnu: null,
      fallbackLegalDongName: "덕산읍",
    });
    expect(parcels).toHaveLength(1);
    expect(parcels[0].distanceM).toBe(30);
    expect(parcels[0].jimok).toBe("과");
  });
});

/** 중심점 (36.9103965886257, 127.516512512898) 주변 20m 정사각형(EPSG:5179) — 경계까지 10m */
function squareAtCenter(): [number, number][] {
  const { x, y } = wgs84ToEpsg5179(36.9103965886257, 127.516512512898);
  return [
    [x - 10, y - 10],
    [x + 10, y - 10],
    [x + 10, y + 10],
    [x - 10, y + 10],
    [x - 10, y - 10],
  ] as [number, number][];
}

describe("FarmmapParcelSource (요청 주입)", () => {
  it("반경 조회 → 상세 조회로 인접 필지를 만들고 판독 출처를 남긴다", async () => {
    const urls: string[] = [];
    const ring = squareAtCenter();
    const source = new FarmmapParcelSource("test-key", {
      limiterMs: 0,
      request: async (url) => {
        urls.push(url);
        if (url.includes("getAreaBasedFarmmapInfo")) return AREA_JSON;
        if (url.includes("getIdBasedFarmmapInfo")) return detailJson("437502533000623", ring);
        return NODATA_XML;
      },
    });

    const result = await source.findNearby({
      pnu: "4375025330103790000",
      address: "충북 진천군 덕산읍 용몽리 379",
      jibun: "379",
      legalDongCode: "4375025330",
      legalDongName: "덕산읍",
      lat: 36.9103965886257,
      lng: 127.516512512898,
      radiusM: 30,
    });

    expect(result.status).toBe("verified");
    expect(result.parcels).toHaveLength(2);
    expect(result.parcels.every((p) => p.distanceM > 0 && p.distanceM <= 30)).toBe(true);
    expect(result.parcels.some((p) => p.pnu === "4375025330103790000")).toBe(false);
    expect(result.message).toContain("팜맵 판독");
    // 카카오 주소검색이 준 좌표(36.9103966, 127.5165125)를 EPSG:5179 로 변환한 값
    expect(urls[0]).toContain("positionX=1001470.941");
    expect(urls[0]).toContain("positionY=1879117.555");
    // 경계에 붙은 이웃이 빠지지 않게 조회 반경은 30+20=50m 로 넓히고, 경계 거리로 30m 이내만 남긴다
    expect(urls[0]).toContain("radius=50");
    // 반경 조회 1회 + 상세 2회
    expect(urls.filter((u) => u.includes("getAreaBasedFarmmapInfo"))).toHaveLength(1);
    expect(urls.filter((u) => u.includes("getIdBasedFarmmapInfo"))).toHaveLength(2);
  });

  it("결과 없음(NODATA XML)은 오류가 아니라 '판독 없음'으로 돌려준다", async () => {
    const source = new FarmmapParcelSource("test-key", {
      limiterMs: 0,
      request: async () => NODATA_XML,
    });
    const result = await source.findNearby({
      pnu: null,
      address: "충북 진천군 덕산읍 용몽리 379",
      jibun: "379",
      legalDongCode: "4375025330",
      legalDongName: "덕산읍",
      lat: 36.9103965886257,
      lng: 127.516512512898,
      radiusM: 30,
    });
    expect(result.status).toBe("verified");
    expect(result.parcels).toEqual([]);
    expect(result.message).toContain("없음");
  });

  it("키 오류·필수값 오류는 api_error 로 돌려준다", async () => {
    const source = new FarmmapParcelSource("test-key", {
      limiterMs: 0,
      request: async () => PARAM_ERROR_XML,
    });
    const result = await source.findNearby({
      pnu: null,
      address: "충북 진천군 덕산읍 용몽리 379",
      jibun: "379",
      legalDongCode: "4375025330",
      legalDongName: "덕산읍",
      lat: 36.9103965886257,
      lng: 127.516512512898,
      radiusM: 30,
    });
    expect(result.status).toBe("api_error");
    expect(result.message).toContain("11");
  });

  it("좌표를 못 얻으면 수동 확인으로 남긴다(카카오 키 없음)", async () => {
    const source = new FarmmapParcelSource("test-key", { limiterMs: 0, request: async () => AREA_JSON });
    const result = await source.findNearby({
      pnu: null,
      address: "충북 진천군 덕산읍 용몽리 379",
      jibun: "379",
      legalDongCode: "4375025330",
      legalDongName: "덕산읍",
      lat: null,
      lng: null,
      radiusM: 30,
    });
    expect(result.status).toBe("manual_needed");
    expect(result.parcels).toEqual([]);
  });
});
