/**
 * 시군구별 법정동(읍·면·동) 코드 목록.
 *
 * 건축HUB 건축인허가정보(`getApBasisOulnInfo`)는 `sigunguCd`(5자리)와 `bjdongCd`(법정동코드 뒤 5자리)를
 * 모두 요구하며, `bjdongCd="00000"`으로 호출하면 0건이 반환된다.
 * 따라서 시군구 아래 실제 읍·면·동 코드를 순회해야 한다.
 *
 * 코드 출처: 행정안전부 행정표준코드 법정동코드(10자리)의 뒤 5자리.
 * 예) 진천읍 4375025000 → bjdongCd 25000, 덕산읍 4375025300 → 25300.
 * (읍 승격·면 통폐합으로 번호가 연속하지 않을 수 있으므로 실제 코드값을 그대로 적는다.)
 */

export interface LegalDong {
  /** bjdongCd 5자리 (법정동코드 10자리 뒤 5자리) */
  code: string;
  /** 읍·면·동 이름 */
  name: string;
}

/** sigunguCd(5자리) → 하위 읍·면·동 목록 */
export const LEGAL_DONGS: Record<string, LegalDong[]> = {
  // 충청북도 진천군
  "43750": [
    { code: "25000", name: "진천읍" },
    { code: "25300", name: "덕산읍" },
    { code: "32000", name: "초평면" },
    { code: "33000", name: "문백면" },
    { code: "34000", name: "백곡면" },
    { code: "35000", name: "이월면" },
    { code: "37000", name: "광혜원면" },
  ],
  // 충청북도 음성군
  "43770": [
    { code: "25000", name: "음성읍" },
    { code: "25300", name: "금왕읍" },
    { code: "31000", name: "소이면" },
    { code: "32000", name: "원남면" },
    { code: "33000", name: "맹동면" },
    { code: "34000", name: "대소면" },
    { code: "35000", name: "삼성면" },
    { code: "36000", name: "생극면" },
    { code: "37000", name: "감곡면" },
  ],
};

/**
 * 목록에 없는 시군구를 조회할 때 시도하는 표준 읍·면·동 코드 슬롯.
 * (읍 250·253, 면 310~390) — 실제로 없는 코드는 0건으로 돌아오므로 안전하다.
 */
const STANDARD_DONG_SLOTS = [
  "25000",
  "25300",
  "31000",
  "32000",
  "33000",
  "34000",
  "35000",
  "36000",
  "37000",
  "38000",
  "39000",
  "40000",
];

export type DongResolution = {
  dongs: LegalDong[];
  /** 목록에 없어 표준 슬롯으로 추정 조회했는지 */
  estimated: boolean;
};

/** 시군구코드로 순회할 읍·면·동 코드를 결정한다. */
export function resolveLegalDongs(sigunguCd: string): DongResolution {
  const key = String(sigunguCd ?? "").replace(/[^0-9]/g, "").slice(0, 5);
  const listed = LEGAL_DONGS[key];
  if (listed && listed.length > 0) return { dongs: listed, estimated: false };
  return {
    dongs: STANDARD_DONG_SLOTS.map((code) => ({ code, name: code })),
    estimated: true,
  };
}

/** 법정동코드(10자리) 생성 */
export function legalDongCode(sigunguCd: string, bjdongCd: string): string | null {
  const sgg = String(sigunguCd ?? "").replace(/[^0-9]/g, "");
  const bjd = String(bjdongCd ?? "").replace(/[^0-9]/g, "");
  if (sgg.length !== 5 || bjd.length !== 5) return null;
  return `${sgg}${bjd}`;
}
