/**
 * 시군구 농지 담당 부서·대표전화 상수 (민원 초안·현장 확인 리포트용)
 *
 * 민원 초안의 수신처를 “○○군청 농지 담당 부서”라는 막연한 표기 대신, 실제 부서명과
 * 전화번호로 채워 바로 전화해 확인할 수 있게 한다.
 *
 * - 값은 각 시군구 누리집의 청사 안내·부서별 전화번호 안내(2026-12 확인)에서 옮긴 **대표(민원콜센터)
 *   전화**이고, 부서 직통번호는 확인된 곳만 넣었다. 2026-12-10에 진천·음성 인접 지역인
 *   세종특별자치시·대전광역시·천안시·아산시·공주시를 각 시 누리집(민원콜센터·부서별 전화번호·
 *   농지전용 담당 안내)에서 확인해 더했다.
 * - 2026-12-16에는 충북 인접 시군구의 **농지전용 담당 팀**과 경기 동남부(이천·안성)를 각 시군 누리집의
 *   직원업무안내·사전심사청구제·민원사무편람에서 확인해 보강했다.
 *   증평군(농업유통과 농정기획팀 043-835-3712) · 괴산군(신속민원과 인허가팀 043-830-3742/3744) ·
 *   청주시(농업정책과 농지관리팀 043-201-2141, 구별 담당 2142~2144) · 이천시(허가과 031-644-2482) ·
 *   안성시(농업정책과 농지관리팀 031-678-2531~2536).
 *   여주시는 누리집(`yeoju.go.kr`)이 이 실행 환경에서 응답하지 않아(연결 시간 초과) 공식 확인을 못 했으므로
 *   넣지 않았다 — 확인되지 않은 번호는 폴백 문구로 남긴다.
 * - 2026-12-17에는 충북 북부(충주·제천·단양)와 경기 남부·동부(광주·양평·가평)를 각 시군 누리집의
 *   부서별 직원·업무 안내에서 확인해 보강했다. 충주시 허가민원과 농지관리팀(043-850-1740~1743) ·
 *   제천시 신속허가과 농지관리팀(043-641-6811~6814) · 단양군 농업축산과 농업정책팀(043-420-2701,
 *   농지 담당 2704/2705) · 경기 광주시 도시개발과 농지관리팀(031-760-2630, 농지전용협의 4712/4713) ·
 *   양평군 허가과 허가1팀(031-770-2601, 농지전용 담당 3417/2602) · 가평군 허가과 농지허가팀
 *   (031-580-4776·4777, 농지전용·개간 인허가). 여주시는 이날도 누리집이 연결 시간 초과(HTTP 504)로
 *   열리지 않아 **넣지 않았다** — 제3자 블로그·집계 사이트에 보이는 번호는 공식 확인이 아니므로 쓰지 않는다.
 * - 2026-12-18에는 경기 남부 미등록 시군구 중 공식 누리집을 직접 확인한 **평택시**와 **오산시**를 더했다.
 *   평택시 건축허가과 농지전용팀(031-8024-4190~4192, 사전심사청구제·직원업무안내에서 확인) ·
 *   오산시 도시농업과 농업정책팀(031-8036-7622~7626, 직원안내에서 농지 사후관리·농지전용협의 담당 확인).
 *   여주시는 이날도 누리집(`yeoju.go.kr`)이 연결 시간 초과(웹 504)로 공식 확인을 못 해 넣지 않았다(폴백 유지).
 * - 2026-12-19에는 경기 남부·동부 미등록 시군 중 공식 누리집에서 직접 확인한 **시흥시**·**하남시**·
 *   **의왕시**·**군포시**를 더했다. 시흥시 농업기술센터 농업정책과 농지관리팀(031-310-2310~2312, 직원
 *   안내)·하남시 식품위생농업과 도시농업팀(031-790-5311·5292·5769, 직원검색)·의왕시 도시농업과
 *   농업지원팀(031-345-2391·2392, 조직 및 전화번호)·군포시 민생경제과 도시농업팀(031-390-3675·3678,
 *   행정업무 및 조직도). 여주시는 이날도 누리집(`yeoju.go.kr`)이 연결 시간 초과로 공식 확인을 못 해
 *   넣지 않았다(폴백 유지).
 * - 조직 개편으로 부서명·번호는 바뀔 수 있으므로 화면에서는 “대표전화는 통화 전 확인”이라는
 *   안내를 함께 보여 준다(`REGION_CONTACT_DISCLAIMER`).
 * - 등록되지 않은 시군구는 번호를 지어내지 않고 `○○시/군/구청 대표전화 · 농지 담당 부서 문의`
 *   폴백 문구로 돌려준다. 처음 보는 지역이어도 초안이 틀린 번호를 싣지 않게 하기 위해서다.
 * - 서버 호출·과금 없음: 순수 상수와 함수만 둔다.
 */

export interface RegionContact {
  /** 입력으로 받은 시군구명(정리된 표기) */
  sigunguName: string;
  /** 청사 이름 — 진천군청 · 서울특별시청 */
  agency: string;
  /** 농지 담당 부서 (확인된 곳만, 없으면 null) */
  department: string | null;
  /** 대표(민원콜센터) 전화 */
  phone: string | null;
  /** 부서 직통 전화 (확인된 곳만) */
  departmentPhone: string | null;
  /** 함께 보여 줄 안내 — 문자·일반전화·운영시간 등 */
  note: string | null;
  homepage: string | null;
  /** 상수에 등록된 시군구인지 (false면 폴백 문구) */
  matched: boolean;
}

/** 표에 넣는 값 (sigunguName·matched는 조회할 때 채운다) */
type RegionContactEntry = Omit<RegionContact, "sigunguName" | "matched">;

/**
 * 시군구별 담당 부서·대표전화.
 * 모든 번호는 공개된 시군구 안내에서 확인한 값이며, 확인되지 않은 항목은 null로 둔다.
 */
const ENTRIES: Record<string, RegionContactEntry> = {
  // ── 충청북도 ────────────────────────────────────────────────
  진천군: {
    agency: "진천군청",
    department: "농업정책과",
    phone: "043-539-3114",
    departmentPhone: "043-539-3500",
    note: "농지전용 허가·농지관리 담당(농업기술센터 농업정책과) · 대표 043-539-3114",
    homepage: "https://www.jincheon.go.kr",
  },
  음성군: {
    agency: "음성군청",
    department: "농정과",
    phone: "043-871-3114",
    departmentPhone: null,
    note: "농지전용 신고·허가 담당 부서(민원상담 사전예약 안내 기준)",
    homepage: "https://www.eumseong.go.kr",
  },
  청주시: {
    agency: "청주시청",
    department: "농업정책과 농지관리팀",
    phone: "043-201-0001",
    departmentPhone: "043-201-2141",
    note: "농지전용허가·협의(농지관리팀): 팀장 043-201-2141 · 담당 043-201-2142(상당·청원 북이) / 043-201-2143(흥덕·청원 오창) / 043-201-2144(서원·청원 내수) · 365민원콜센터 043-201-0001",
    homepage: "https://www.cheongju.go.kr",
  },
  충주시: {
    agency: "충주시청",
    department: "허가민원과 농지관리팀",
    phone: "043-120",
    departmentPhone: "043-850-1740",
    note: "농지전용 허가·농지취득자격증명(허가민원과 농지관리팀): 팀장 043-850-1740 · 담당 043-850-1741(주덕·대소원·신니·노은·앙성·중앙탑·소태·용산·지현·문화·봉방·칠금금릉·연수·목행용탄) / 043-850-1742 / 043-850-1743(농지취득자격증명 동지역·살미·수안보, 농지이용실태조사) · 시민행복콜센터 043-120(충주2번)",
    homepage: "https://www.chungju.go.kr",
  },
  제천시: {
    agency: "제천시청",
    department: "신속허가과 농지관리팀",
    phone: "043-641-5114",
    departmentPhone: "043-641-6811",
    note: "농지전용 허가·협의, 농지취득자격증명(신속허가과 농지관리팀): 팀장 043-641-6811 · 담당 043-641-6812(봉양·백운·송학) / 043-641-6813(금성·청풍·수산·덕산·한수) / 043-641-6814(동지역·농지이용실태·농지보전부담금) · 대표 043-641-5114(평일 09:00~18:00)",
    homepage: "https://www.jecheon.go.kr",
  },
  보은군: {
    agency: "보은군청",
    department: null,
    phone: "043-540-3000",
    departmentPhone: null,
    note: "대표 043-540-3000 · 4000",
    homepage: "https://www.boeun.go.kr",
  },
  옥천군: {
    agency: "옥천군청",
    department: null,
    phone: "043-730-3114",
    departmentPhone: null,
    note: "대표전화 043-730-3114",
    homepage: "https://oc.go.kr",
  },
  영동군: {
    agency: "영동군청",
    department: null,
    phone: "043-740-3114",
    departmentPhone: null,
    note: "대표전화 043-740-3114",
    homepage: "https://www.yd21.go.kr",
  },
  증평군: {
    agency: "증평군청",
    department: "농업유통과 농정기획팀",
    phone: "043-835-3114",
    departmentPhone: "043-835-3712",
    note: "농지전용 협의·허가(농업유통과 농정기획팀) 043-835-3712 · 농지대장·이용실태 043-835-3714 · 대표 043-835-3114",
    homepage: "https://www.jp.go.kr",
  },
  괴산군: {
    agency: "괴산군청",
    department: "신속민원과 인허가팀",
    phone: "043-830-3114",
    departmentPhone: "043-830-3742",
    note: "농지전용 허가·협의(신속민원과 인허가팀) 043-830-3742(감물·장연·연풍·청천·불정) / 043-830-3744(괴산·칠성·문광·청안·사리·소수) · 농지 사후관리 043-830-3165 · 대표 043-830-3114",
    homepage: "https://www.goesan.go.kr",
  },
  단양군: {
    agency: "단양군청",
    department: "농업축산과 농업정책팀",
    phone: "043-420-3114",
    departmentPhone: "043-420-2701",
    note: "농지·농지전용 허가(농업축산과 농업정책팀): 팀장 043-420-2701 · 담당 043-420-2704(매포·가곡·어상천·영춘) / 043-420-2705(단양읍·단성·대강·적성, 농지보전) · 교환 043-420-2114 · 대표 043-420-3114",
    homepage: "https://www.danyang.go.kr",
  },

  // ── 충청남도·대전·세종 (진천·음성 인접) ────────────────────
  세종시: {
    agency: "세종특별자치시청",
    department: "농업정책과",
    phone: "044-120",
    departmentPhone: null,
    note: "농지전용허가(변경허가) 담당: 농업정책과 농지관리팀 · 민원콜센터 044-120(평일 08:30~18:30, 토·공휴일 09:00~18:00)",
    homepage: "https://www.sejong.go.kr",
  },
  대전광역시: {
    agency: "대전광역시청",
    department: null,
    phone: "042-120",
    departmentPhone: null,
    note: "대전120콜센터(365일 · 평일 08:00~21:00, 토·공휴일 09:00~18:00) · 농지전용허가는 사업지 관할 자치구에서 처리",
    homepage: "https://www.daejeon.go.kr",
  },
  천안시: {
    agency: "천안시청",
    department: "허가과 농지전용팀",
    phone: "1422-36",
    departmentPhone: "041-521-2163",
    note: "농지전용허가 총괄(허가과 농지전용팀) · 시청 콜센터 1422-36(관내 대표번호)",
    homepage: "https://www.cheonan.go.kr",
  },
  아산시: {
    agency: "아산시청",
    department: "허가과 농지전용팀",
    phone: "1422-42",
    departmentPhone: "041-540-2372",
    note: "농지전용(변경)신고·허가, 농지보전부담금(허가과 농지전용팀) · 시 콜센터 1422-42(관내 대표번호)",
    homepage: "https://www.asan.go.kr",
  },
  공주시: {
    agency: "공주시청",
    department: "농업기술센터 농업정책과",
    phone: "041-840-3800",
    departmentPhone: "041-840-3404",
    note: "농지법 사후관리·농지전용 협의(강북 041-840-3404 · 강남 041-840-3407) · 야간·공휴일은 당직심 연결",
    homepage: "https://www.gongju.go.kr",
  },

  // ── 수도권(서울·인천·경기 주요 시) ─────────────────────────
  서울특별시: {
    agency: "서울특별시청",
    department: null,
    phone: "02-120",
    departmentPhone: null,
    note: "120다산콜센터(365일 24시간) — 서울 25개 구청 대표번호도 120으로 연결됩니다",
    homepage: "https://www.seoul.go.kr",
  },
  인천광역시: {
    agency: "인천광역시청",
    department: null,
    phone: "032-120",
    departmentPhone: null,
    note: "미추홀콜센터(24시간, 유료) — 시외·휴대전화는 032-120",
    homepage: "https://www.incheon.go.kr",
  },
  수원시: {
    agency: "수원시청",
    department: null,
    phone: "031-5191-2114",
    departmentPhone: null,
    note: "휴먼콜센터 · 전국대표 1899-3300",
    homepage: "https://www.suwon.go.kr",
  },
  성남시: {
    agency: "성남시청",
    department: null,
    phone: "1577-3100",
    departmentPhone: null,
    note: "성남콜센터 (평일 09:00~18:00)",
    homepage: "https://www.seongnam.go.kr",
  },
  고양시: {
    agency: "고양시청",
    department: null,
    phone: "031-909-9000",
    departmentPhone: null,
    note: "고양시민원콜센터 (평일 08:00~21:00)",
    homepage: "https://www.goyang.go.kr",
  },
  용인시: {
    agency: "용인시청",
    department: null,
    phone: "031-6193-2114",
    departmentPhone: null,
    note: "민원상담 콜센터 · 대표 1577-1122",
    homepage: "https://www.yongin.go.kr",
  },
  부천시: {
    agency: "부천시청",
    department: null,
    phone: "032-320-3000",
    departmentPhone: null,
    note: "부천시 365콜센터 (평일 08~19시)",
    homepage: "https://www.bucheon.go.kr",
  },
  안산시: {
    agency: "안산시청",
    department: null,
    phone: "1666-1234",
    departmentPhone: null,
    note: "민원상담 콜센터 · 일반전화 031-430-8100",
    homepage: "https://www.ansan.go.kr",
  },
  안양시: {
    agency: "안양시청",
    department: null,
    phone: "031-8045-7000",
    departmentPhone: null,
    note: "열린콜센터",
    homepage: "https://www.anyang.go.kr",
  },
  화성시: {
    agency: "화성시청",
    department: null,
    phone: "1577-4200",
    departmentPhone: null,
    note: "민원안내콜센터 · 일반전화 031-370-3900",
    homepage: "https://www.hscity.go.kr",
  },
  남양주시: {
    agency: "남양주시청",
    department: null,
    phone: "031-590-2114",
    departmentPhone: null,
    note: "민원콜센터 (평일 09:00~18:00)",
    homepage: "https://www.nyj.go.kr",
  },
  평택시: {
    agency: "평택시청",
    department: "건축허가과 농지전용팀",
    phone: "031-8024-5000",
    departmentPhone: "031-8024-4191",
    note: "농지전용 허가·변경허가(건축허가과 농지전용팀): 팀장 031-8024-4190 · 담당 031-8024-4191(안출 진흥지역·지제·팽성읍) / 031-8024-4192(본청 동지역·진흥지역 송출관할) · 민원상담 콜센터 031-8024-5000(평일 08:30~18:30)",
    homepage: "https://www.pyeongtaek.go.kr",
  },
  오산시: {
    agency: "오산시청",
    department: "도시농업과 농업정책팀",
    phone: "031-8036-8036",
    departmentPhone: "031-8036-7623",
    note: "농지 사후관리·불법 농지 처리(도시농업과 농업정책팀): 팀장 031-8036-7622(농지관리 총괄) · 담당 031-8036-7623(농지전수조사·농지 사후관리·처분의무·원상회복) / 031-8036-7626(개발행위·건축허가 농지전용협의) / 031-8036-7625(농지대장) · 대표전화 031-8036-8036(365일 24시간)",
    homepage: "https://www.osan.go.kr",
  },
  시흥시: {
    agency: "시흥시청",
    department: "농업기술센터 농업정책과 농지관리팀",
    phone: "031-310-2114",
    departmentPhone: "031-310-2312",
    note: "농지전용 허가·농지타용도일시사용 협의·농지보전부담금·농지개량행위(성토) 신고(농업기술센터 농업정책과 농지관리팀): 팀장 031-310-2310 · 담당 031-310-2312 · 농지 불법 전용 지도단속 031-310-6199 · 과장 031-310-6200 · 대표 031-310-2114",
    homepage: "https://www.siheung.go.kr",
  },
  하남시: {
    agency: "하남시청",
    department: "식품위생농업과 도시농업팀",
    phone: "031-790-6114",
    departmentPhone: "031-790-5292",
    note: "농지전용 협의·농지보전부담금·농지의 타용도 일시사용 허가(식품위생농업과 도시농업팀): 팀장 031-790-5311 · 담당 031-790-5292(총괄) / 031-790-5769 · 농지대장·이용실태·불법농지 처분 031-790-5189 · 과장 031-790-6830 · 하남시 콜센터 031-790-6114(평일 09:00~18:00)",
    homepage: "https://www.hanam.go.kr",
  },
  의왕시: {
    agency: "의왕시청",
    department: "도시농업과 농업지원팀",
    phone: "031-345-2114",
    departmentPhone: "031-345-2391",
    note: "농지전용 허가·협의, 농지대장·농지보전부담금·농지이용실태조사·불법농지 단속(도시농업과 농업지원팀): 팀장 031-345-2391(농지 민원 상담·농지전용 허가·협의[내손·청계]) · 담당 031-345-2392(농지전용 허가·협의[부곡·고천·오전], 농지이용실태조사, 불법농지 단속) · 대표 031-345-2114",
    homepage: "https://www.uiwang.go.kr",
  },
  군포시: {
    agency: "군포시청",
    department: "민생경제과 도시농업팀",
    phone: "031-392-3000",
    departmentPhone: "031-390-3678",
    note: "농지 취득·농지대장·이용관리·농지전용협의·농지이용실태(민생경제과 도시농업팀): 팀장 031-390-3675 · 담당 031-390-3678 · 과장 031-390-0280 · 민원콜센터 031-392-3000(평일 08:30~18:30)",
    homepage: "https://www.gunpo.go.kr",
  },
  파주시: {
    agency: "파주시청",
    department: null,
    phone: "031-940-4114",
    departmentPhone: null,
    note: "파주시 민원콜센터 (평일 09:00~19:00)",
    homepage: "https://www.paju.go.kr",
  },
  김포시: {
    agency: "김포시청",
    department: null,
    phone: "031-980-2114",
    departmentPhone: null,
    note: "김포시 민원콜센터 (평일 08:30~18:30)",
    homepage: "https://www.gimpo.go.kr",
  },
  이천시: {
    agency: "이천시청",
    department: "허가과",
    phone: "031-644-2000",
    departmentPhone: "031-644-2482",
    note: "농지전용허가 담당(허가과) 031-644-2482 · 사전심사상담 031-644-2653 · 시민원콜센터 031-644-2000(평일 09:00~18:00, 근무시간 외 당직실)",
    homepage: "https://www.icheon.go.kr",
  },
  안성시: {
    agency: "안성시청",
    department: "농업정책과 농지관리팀",
    phone: "031-678-2114",
    departmentPhone: "031-678-2531",
    note: "농지전용허가·협의(농업정책과 농지관리팀): 팀장 031-678-2531 · 담당 031-678-2532(양성·원곡) / 031-678-2533(공도·대덕·서운·미양) / 031-678-2536(안성1·2·3동·고삼) · 시민원상담콜센터 031-678-2114",
    homepage: "https://www.anseong.go.kr",
  },
  광주시: {
    agency: "광주시청",
    department: "도시개발과 농지관리팀",
    phone: "031-760-2000",
    departmentPhone: "031-760-2630",
    note: "농지전용협의·농지보전부담금(도시개발과 농지관리팀): 팀장 031-760-2630 · 담당 031-760-4712(곤지암·퇴촌·경안·쌍령·송정·탄벌·광남) / 031-760-4713(초월·오포·타용도 일시사용) · 농지보전부담금 031-760-4714 · 대표 031-760-2000",
    homepage: "https://www.gjcity.go.kr",
  },
  양평군: {
    agency: "양평군청",
    department: "허가과 허가1팀",
    phone: "031-770-2114",
    departmentPhone: "031-770-2601",
    note: "농지전용·개발행위 허가(허가과): 과장 031-770-2530 · 허가1팀장 031-770-2601 · 담당 031-770-3417(양서·청운) / 031-770-2602(강하·옥천) · 허가2팀 031-770-3435(서종·개군) / 031-770-2365(지평·양동) · 허가3팀 031-770-3415(양평읍·강상) / 031-770-3426(용문·단월) · 대표 031-770-2114",
    homepage: "https://www.yp21.go.kr",
  },
  가평군: {
    agency: "가평군청",
    department: "허가과 농지허가팀",
    phone: "031-580-2114",
    departmentPhone: "031-580-4776",
    note: "농지전용·개간 인허가(허가과 농지허가팀): 팀장 031-580-4776 · 담당 031-580-4777(가평읍) / 031-580-2403(상면·조종) / 031-580-2399(설악) / 031-580-4778(청평·북면) · 허가과장 031-580-4563 · 민원콜센터 031-580-2114",
    homepage: "https://www.gp.go.kr",
  },
};

/** 서울 자치구 — 구청 대표번호가 120다산콜센터로 연결된다 */
const SEOUL_GU = [
  "종로구",
  "중구",
  "용산구",
  "성동구",
  "광진구",
  "동대문구",
  "중랑구",
  "성북구",
  "강북구",
  "도봉구",
  "노원구",
  "은평구",
  "서대문구",
  "마포구",
  "양천구",
  "강서구",
  "구로구",
  "금천구",
  "영등포구",
  "동작구",
  "관악구",
  "서초구",
  "강남구",
  "송파구",
  "강동구",
];

for (const gu of SEOUL_GU) {
  ENTRIES[gu] = {
    agency: `${gu}청`,
    department: null,
    phone: "02-120",
    departmentPhone: null,
    note: "서울 120다산콜센터(365일 24시간) — 구청 대표번호도 120으로 연결됩니다",
    homepage: "https://www.seoul.go.kr",
  };
}

/** 같은 곳을 가리키는 다른 표기 (시군구명은 수집 경로에 따라 조금씩 다르다) */
const ALIASES: Record<string, string> = {
  서울: "서울특별시",
  서울시: "서울특별시",
  인천: "인천광역시",
  인천시: "인천광역시",
  청주: "청주시",
  충주: "충주시",
  제천: "제천시",
  진천: "진천군",
  음성: "음성군",
  보은: "보은군",
  옥천: "옥천군",
  영동: "영동군",
  증평: "증평군",
  괴산: "괴산군",
  단양: "단양군",
  세종: "세종시",
  세종시: "세종시",
  대전: "대전광역시",
  대전시: "대전광역시",
  천안: "천안시",
  아산: "아산시",
  공주: "공주시",
  수원: "수원시",
  성남: "성남시",
  고양: "고양시",
  용인: "용인시",
  부천: "부천시",
  안산: "안산시",
  안양: "안양시",
  화성: "화성시",
  남양주: "남양주시",
  평택: "평택시",
  오산: "오산시",
  시흥: "시흥시",
  하남: "하남시",
  의왕: "의왕시",
  군포: "군포시",
  파주: "파주시",
  김포: "김포시",
  이천: "이천시",
  안성: "안성시",
  양평: "양평군",
  가평: "가평군",
};

/** 조회 키 만들기 — 공백 제거, 특례시 표기 통일 */
function normalizeKey(name: string): string {
  const compact = name.replace(/\s+/g, "");
  return compact.replace(/특례시$/, "시").replace(/특별자치시$/, "시");
}

/** 청사 이름만 (○○군 → ○○군청) */
export function agencyOfficeNameOf(sigunguName: string | null | undefined): string {
  const name = (sigunguName ?? "").trim();
  if (!name) return "관할 시군구청";
  if (name.endsWith("청")) return name;
  return `${name}청`;
}

/** 시군구명으로 담당 부서·대표전화를 찾는다. 없으면 폴백(matched=false) */
export function regionContactOf(sigunguName: string | null | undefined): RegionContact {
  const raw = (sigunguName ?? "").trim().replace(/\s+/g, " ");
  const key = normalizeKey(raw);
  const resolved = ENTRIES[key] ? key : ALIASES[key];
  const entry = resolved ? ENTRIES[resolved] : undefined;
  if (entry) {
    return { ...entry, sigunguName: raw || entry.agency.replace(/청$/, ""), matched: true };
  }
  return {
    sigunguName: raw,
    agency: agencyOfficeNameOf(raw),
    department: null,
    phone: null,
    departmentPhone: null,
    note: null,
    homepage: null,
    matched: false,
  };
}

/**
 * 민원 초안·리포트에 쓰는 수신처 한 줄.
 * - 등록된 곳: `진천군청 농업정책과 (043-539-3500)`
 * - 모르는 곳: `○○군청 대표전화 · 농지 담당 부서 문의` (번호를 지어내지 않는다)
 */
export function regionContactLine(contact: RegionContact): string {
  if (!contact.matched) {
    return `${contact.agency || "관할 시군구청"} 대표전화 · 농지 담당 부서 문의`;
  }
  const department = contact.department ? ` ${contact.department}` : "";
  const call = contact.departmentPhone ?? contact.phone;
  if (!call) return `${contact.agency}${department} · 대표전화 확인 필요`;
  return `${contact.agency}${department} (${call})`;
}

/** 화면·문서에 함께 넣는 안내 문구 (없으면 null) */
export function regionContactNote(contact: RegionContact): string | null {
  if (!contact.matched) {
    return "관할 시군구 누리집의 ‘부서별 전화번호’에서 농지 담당 부서를 먼저 확인하세요.";
  }
  return contact.note;
}

/** 리포트 유의사항에 넣는 공통 문구 */
export const REGION_CONTACT_DISCLAIMER =
  "수신처 전화번호는 각 시군구 누리집의 청사·부서 안내(2026-12 확인)를 옮긴 값입니다. 조직 개편으로 부서명·번호가 바뀔 수 있으니 통화 전에 대표전화로 한 번 더 확인하세요.";
