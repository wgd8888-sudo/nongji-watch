/**
 * 시군구별 법정동(읍·면·리) 코드 목록.
 *
 * 건축HUB 건축인허가정보(`getApBasisOulnInfo`)는 `sigunguCd`(5자리)와 `bjdongCd`(법정동코드 뒤 5자리)를
 * 모두 요구하며, `bjdongCd="00000"`으로 호출하면 0건이 반환된다.
 * 특히 읍·면 지역은 인허가 건이 **리 단위 법정동코드**로 적재되어 있어, 읍·면 코드(예: 덕산읍 25300)만
 * 조회하면 혁신도시 블록 같은 일부만 잡힌다. 그래서 읍·면 코드와 산하 리 코드를 모두 순회한다.
 *
 * 코드 출처: 행정안전부 행정표준코드관리시스템(https://www.code.go.kr) 법정동코드 전체자료.
 * 예) 진천읍 4375025000 → bjdongCd 25000, 덕산읍 옥동리 4375025321 → 25321.
 */

export interface LegalDong {
  /** bjdongCd 5자리 (법정동코드 10자리 뒤 5자리) */
  code: string;
  /** 리 이름(읍·면 단위 항목이면 읍·면 이름) */
  name: string;
  /** 소속 읍·면 이름 (읍·면 단위 항목이면 없음) */
  parent?: string;
}

/** sigunguCd(5자리) → 하위 읍·면 및 리 목록 */
export const LEGAL_DONGS: Record<string, LegalDong[]> = {
  // 충청북도 진천군
  "43750": [
    // 진천읍
    { code: "25000", name: "진천읍" },
    { code: "25021", name: "교성리", parent: "진천읍" },
    { code: "25022", name: "신정리", parent: "진천읍" },
    { code: "25023", name: "원덕리", parent: "진천읍" },
    { code: "25024", name: "읍내리", parent: "진천읍" },
    { code: "25025", name: "성석리", parent: "진천읍" },
    { code: "25026", name: "벽암리", parent: "진천읍" },
    { code: "25027", name: "행정리", parent: "진천읍" },
    { code: "25028", name: "장관리", parent: "진천읍" },
    { code: "25029", name: "건송리", parent: "진천읍" },
    { code: "25030", name: "지암리", parent: "진천읍" },
    { code: "25031", name: "사석리", parent: "진천읍" },
    { code: "25032", name: "문봉리", parent: "진천읍" },
    { code: "25033", name: "상계리", parent: "진천읍" },
    { code: "25034", name: "금암리", parent: "진천읍" },
    { code: "25035", name: "연곡리", parent: "진천읍" },
    { code: "25036", name: "삼덕리", parent: "진천읍" },
    { code: "25037", name: "송두리", parent: "진천읍" },
    { code: "25038", name: "가산리", parent: "진천읍" },
    { code: "25039", name: "상신리", parent: "진천읍" },
    { code: "25040", name: "산척리", parent: "진천읍" },
    // 덕산읍
    { code: "25300", name: "덕산읍" },
    { code: "25321", name: "옥동리", parent: "덕산읍" },
    { code: "25322", name: "화상리", parent: "덕산읍" },
    { code: "25323", name: "산수리", parent: "덕산읍" },
    { code: "25324", name: "인산리", parent: "덕산읍" },
    { code: "25325", name: "두촌리", parent: "덕산읍" },
    { code: "25326", name: "석장리", parent: "덕산읍" },
    { code: "25327", name: "기전리", parent: "덕산읍" },
    { code: "25328", name: "구산리", parent: "덕산읍" },
    { code: "25329", name: "신척리", parent: "덕산읍" },
    { code: "25330", name: "용몽리", parent: "덕산읍" },
    { code: "25331", name: "한천리", parent: "덕산읍" },
    { code: "25332", name: "합목리", parent: "덕산읍" },
    // 초평면
    { code: "32000", name: "초평면" },
    { code: "32021", name: "신통리", parent: "초평면" },
    { code: "32022", name: "영구리", parent: "초평면" },
    { code: "32023", name: "화산리", parent: "초평면" },
    { code: "32024", name: "용정리", parent: "초평면" },
    { code: "32025", name: "금곡리", parent: "초평면" },
    { code: "32026", name: "오갑리", parent: "초평면" },
    { code: "32027", name: "연담리", parent: "초평면" },
    { code: "32028", name: "용기리", parent: "초평면" },
    { code: "32029", name: "용산리", parent: "초평면" },
    { code: "32030", name: "은암리", parent: "초평면" },
    { code: "32031", name: "진암리", parent: "초평면" },
    { code: "32032", name: "중석리", parent: "초평면" },
    // 문백면
    { code: "33000", name: "문백면" },
    { code: "33021", name: "문덕리", parent: "문백면" },
    { code: "33022", name: "사양리", parent: "문백면" },
    { code: "33023", name: "장월리", parent: "문백면" },
    { code: "33025", name: "평산리", parent: "문백면" },
    { code: "33026", name: "계산리", parent: "문백면" },
    { code: "33027", name: "봉죽리", parent: "문백면" },
    { code: "33028", name: "은탄리", parent: "문백면" },
    { code: "33029", name: "도하리", parent: "문백면" },
    { code: "33030", name: "옥성리", parent: "문백면" },
    { code: "33031", name: "태락리", parent: "문백면" },
    { code: "33032", name: "구산동리", parent: "문백면" },
    // 백곡면
    { code: "34000", name: "백곡면" },
    { code: "34021", name: "석현리", parent: "백곡면" },
    { code: "34022", name: "용덕리", parent: "백곡면" },
    { code: "34023", name: "성대리", parent: "백곡면" },
    { code: "34024", name: "양백리", parent: "백곡면" },
    { code: "34025", name: "구수리", parent: "백곡면" },
    { code: "34026", name: "갈월리", parent: "백곡면" },
    { code: "34027", name: "대문리", parent: "백곡면" },
    { code: "34028", name: "명암리", parent: "백곡면" },
    { code: "34029", name: "사송리", parent: "백곡면" },
    // 이월면
    { code: "35000", name: "이월면" },
    { code: "35021", name: "사곡리", parent: "이월면" },
    { code: "35022", name: "중산리", parent: "이월면" },
    { code: "35023", name: "노원리", parent: "이월면" },
    { code: "35024", name: "장양리", parent: "이월면" },
    { code: "35025", name: "송림리", parent: "이월면" },
    { code: "35026", name: "동성리", parent: "이월면" },
    { code: "35027", name: "삼용리", parent: "이월면" },
    { code: "35028", name: "신월리", parent: "이월면" },
    { code: "35029", name: "미잠리", parent: "이월면" },
    { code: "35030", name: "신계리", parent: "이월면" },
    { code: "35031", name: "사당리", parent: "이월면" },
    { code: "35032", name: "내촌리", parent: "이월면" },
    // 광혜원면
    { code: "37000", name: "광혜원면" },
    { code: "37021", name: "금곡리", parent: "광혜원면" },
    { code: "37022", name: "월성리", parent: "광혜원면" },
    { code: "37023", name: "회죽리", parent: "광혜원면" },
    { code: "37024", name: "죽현리", parent: "광혜원면" },
    { code: "37025", name: "구암리", parent: "광혜원면" },
    { code: "37026", name: "실원리", parent: "광혜원면" },
    { code: "37027", name: "광혜원리", parent: "광혜원면" },
  ],
  // 충청북도 음성군
  "43770": [
    // 음성읍
    { code: "25000", name: "음성읍" },
    { code: "25021", name: "읍내리", parent: "음성읍" },
    { code: "25022", name: "평곡리", parent: "음성읍" },
    { code: "25023", name: "석인리", parent: "음성읍" },
    { code: "25024", name: "한벌리", parent: "음성읍" },
    { code: "25025", name: "용산리", parent: "음성읍" },
    { code: "25026", name: "사정리", parent: "음성읍" },
    { code: "25027", name: "감우리", parent: "음성읍" },
    { code: "25028", name: "소여리", parent: "음성읍" },
    { code: "25029", name: "신천리", parent: "음성읍" },
    { code: "25030", name: "초천리", parent: "음성읍" },
    { code: "25031", name: "동음리", parent: "음성읍" },
    { code: "25032", name: "삼생리", parent: "음성읍" },
    // 금왕읍
    { code: "25300", name: "금왕읍" },
    { code: "25321", name: "무극리", parent: "금왕읍" },
    { code: "25322", name: "금석리", parent: "금왕읍" },
    { code: "25323", name: "정생리", parent: "금왕읍" },
    { code: "25324", name: "육령리", parent: "금왕읍" },
    { code: "25325", name: "백야리", parent: "금왕읍" },
    { code: "25326", name: "용계리", parent: "금왕읍" },
    { code: "25327", name: "봉곡리", parent: "금왕읍" },
    { code: "25328", name: "유촌리", parent: "금왕읍" },
    { code: "25329", name: "신평리", parent: "금왕읍" },
    { code: "25330", name: "본대리", parent: "금왕읍" },
    { code: "25331", name: "내곡리", parent: "금왕읍" },
    { code: "25332", name: "사창리", parent: "금왕읍" },
    { code: "25333", name: "구계리", parent: "금왕읍" },
    { code: "25334", name: "호산리", parent: "금왕읍" },
    { code: "25335", name: "쌍봉리", parent: "금왕읍" },
    { code: "25336", name: "유포리", parent: "금왕읍" },
    { code: "25337", name: "오선리", parent: "금왕읍" },
    { code: "25338", name: "도청리", parent: "금왕읍" },
    { code: "25339", name: "내송리", parent: "금왕읍" },
    { code: "25340", name: "각회리", parent: "금왕읍" },
    { code: "25341", name: "삼봉리", parent: "금왕읍" },
    { code: "25342", name: "행제리", parent: "금왕읍" },
    // 대소읍
    { code: "25600", name: "대소읍" },
    { code: "25621", name: "오산리", parent: "대소읍" },
    { code: "25622", name: "태생리", parent: "대소읍" },
    { code: "25623", name: "소석리", parent: "대소읍" },
    { code: "25624", name: "성본리", parent: "대소읍" },
    { code: "25625", name: "부윤리", parent: "대소읍" },
    { code: "25626", name: "수태리", parent: "대소읍" },
    { code: "25627", name: "삼정리", parent: "대소읍" },
    { code: "25628", name: "미곡리", parent: "대소읍" },
    { code: "25629", name: "삼호리", parent: "대소읍" },
    { code: "25630", name: "내산리", parent: "대소읍" },
    { code: "25631", name: "오류리", parent: "대소읍" },
    { code: "25632", name: "대풍리", parent: "대소읍" },
    // 소이면
    { code: "31000", name: "소이면" },
    { code: "31021", name: "대장리", parent: "소이면" },
    { code: "31022", name: "후미리", parent: "소이면" },
    { code: "31023", name: "중동리", parent: "소이면" },
    { code: "31024", name: "문등리", parent: "소이면" },
    { code: "31025", name: "갑산리", parent: "소이면" },
    { code: "31026", name: "봉전리", parent: "소이면" },
    { code: "31027", name: "금고리", parent: "소이면" },
    { code: "31028", name: "충도리", parent: "소이면" },
    { code: "31029", name: "비산리", parent: "소이면" },
    // 원남면
    { code: "32000", name: "원남면" },
    { code: "32021", name: "보천리", parent: "원남면" },
    { code: "32022", name: "보룡리", parent: "원남면" },
    { code: "32023", name: "마송리", parent: "원남면" },
    { code: "32024", name: "상당리", parent: "원남면" },
    { code: "32025", name: "하당리", parent: "원남면" },
    { code: "32026", name: "상노리", parent: "원남면" },
    { code: "32027", name: "하노리", parent: "원남면" },
    { code: "32028", name: "구안리", parent: "원남면" },
    { code: "32029", name: "주봉리", parent: "원남면" },
    { code: "32030", name: "문암리", parent: "원남면" },
    { code: "32031", name: "조촌리", parent: "원남면" },
    { code: "32032", name: "삼용리", parent: "원남면" },
    { code: "32033", name: "덕정리", parent: "원남면" },
    // 맹동면
    { code: "33000", name: "맹동면" },
    { code: "33021", name: "쌍정리", parent: "맹동면" },
    { code: "33022", name: "인곡리", parent: "맹동면" },
    { code: "33023", name: "마산리", parent: "맹동면" },
    { code: "33024", name: "봉현리", parent: "맹동면" },
    { code: "33025", name: "용촌리", parent: "맹동면" },
    { code: "33026", name: "신돈리", parent: "맹동면" },
    { code: "33027", name: "본성리", parent: "맹동면" },
    { code: "33028", name: "두성리", parent: "맹동면" },
    { code: "33029", name: "통동리", parent: "맹동면" },
    { code: "33030", name: "군자리", parent: "맹동면" },
    { code: "33031", name: "동성리", parent: "맹동면" },
    // 삼성면
    { code: "35000", name: "삼성면" },
    { code: "35021", name: "덕정리", parent: "삼성면" },
    { code: "35022", name: "양덕리", parent: "삼성면" },
    { code: "35023", name: "대사리", parent: "삼성면" },
    { code: "35024", name: "용성리", parent: "삼성면" },
    { code: "35025", name: "상곡리", parent: "삼성면" },
    { code: "35026", name: "청용리", parent: "삼성면" },
    { code: "35027", name: "천평리", parent: "삼성면" },
    { code: "35028", name: "선정리", parent: "삼성면" },
    { code: "35029", name: "대정리", parent: "삼성면" },
    { code: "35030", name: "능산리", parent: "삼성면" },
    { code: "35031", name: "용대리", parent: "삼성면" },
    { code: "35032", name: "대야리", parent: "삼성면" },
    // 생극면
    { code: "36000", name: "생극면" },
    { code: "36021", name: "신양리", parent: "생극면" },
    { code: "36022", name: "병암리", parent: "생극면" },
    { code: "36023", name: "도신리", parent: "생극면" },
    { code: "36024", name: "관성리", parent: "생극면" },
    { code: "36025", name: "팔성리", parent: "생극면" },
    { code: "36026", name: "송곡리", parent: "생극면" },
    { code: "36027", name: "임곡리", parent: "생극면" },
    { code: "36028", name: "방축리", parent: "생극면" },
    { code: "36029", name: "차평리", parent: "생극면" },
    { code: "36030", name: "차곡리", parent: "생극면" },
    { code: "36031", name: "오생리", parent: "생극면" },
    { code: "36032", name: "생리", parent: "생극면" },
    // 감곡면
    { code: "37000", name: "감곡면" },
    { code: "37021", name: "오향리", parent: "감곡면" },
    { code: "37022", name: "주천리", parent: "감곡면" },
    { code: "37023", name: "원당리", parent: "감곡면" },
    { code: "37024", name: "상평리", parent: "감곡면" },
    { code: "37025", name: "월정리", parent: "감곡면" },
    { code: "37026", name: "영산리", parent: "감곡면" },
    { code: "37027", name: "사곡리", parent: "감곡면" },
    { code: "37028", name: "문촌리", parent: "감곡면" },
    { code: "37029", name: "오궁리", parent: "감곡면" },
    { code: "37030", name: "상우리", parent: "감곡면" },
    { code: "37031", name: "왕장리", parent: "감곡면" },
    { code: "37032", name: "단평리", parent: "감곡면" },
  ],
};

/**
 * 목록에 없는 시군구를 조회할 때 시도하는 표준 읍·면 코드 슬롯.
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
  /** 순회할 법정동 목록 (읍·면 코드 + 리 코드) */
  dongs: LegalDong[];
  /** 목록에 없어 표준 슬롯으로 추정 조회했는지 */
  estimated: boolean;
};

/** 시군구코드로 순회할 법정동 코드를 결정한다. */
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
