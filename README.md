# 🌾 농지워치 (nongji-watch)

농지법 위반 신고 포상 대상 후보를 **공개 데이터 교차 분석**으로 선별하는 Next.js 대시보드입니다.

소규모 근린생활시설(제1·2종)이 협소한 대지 위에 들어서 있고, 그 필지에 **전·답·과** 농지가 인접해 있으며,
지도에서 **실제 영업** 중인지까지 확인해 우선순위를 매깁니다. 결과는 표·CSV·Markdown으로 내려받아
현장 확인과 신고서 정리에 바로 쓸 수 있습니다.

> ⚠️ 이 시스템은 **위반 여부를 확정하지 않습니다.** 공개 데이터의 교차 분석 결과일 뿐이며, 신고 전에
> 관할 시군구청 농지 담당 부서에서 지목·이용 현황을 확인해야 합니다.
>
> **운영 경로는 100% 실데이터입니다.** 연동되지 않은 출처는 임의 값·가짜 필지로 채우지 않고 비워 두고
> 화면에 `미연동(미조회)`으로 표시합니다. 목업 데이터는 단위 테스트에서만 씁니다.

---

## 주요 기능

| 구분 | 내용 |
| --- | --- |
| 조회 기간 | 기준일로부터 **최근 18개월** 기본, 1~60개월 파라미터 조정 |
| 대상 지역 | **접속자 위치 기반**: `📍 내 위치로 인근 시군구 찾기`(브라우저 Geolocation + 카카오 지역 판별)로 현재 시군구와 반경 40km·거리순 인근 시군구(최대 4곳)를 골라 실행. 위치 권한이 없으면 기존 **충북 진천군(43750)·음성군(43770)** 기본 유지 |
| 소규모 필터 | 근린생활시설 1·2종 + 대지면적 **30~200평(99~661㎡)** 기본, 평 단위로 조정. 인허가 값과 건축물대장 값을 교차 확인(실행당 40건 상한) |
| 인접 농지 | **VWORLD_API_KEY 가 있으면 브이월드 연속지적도, 없으면 팜맵 판독**(`DATA_GO_KR_API_KEY`)을 자동 사용. 반경 **25~30m**(기본 30m) 내 `전`·`답`·`과`, **상가 필지(동일 PNU) 제외**. 거리는 **건물 필지 경계 ↔ 이웃 필지 경계** 기준 |
| 지도 검증 | 네이버(NAVER API HUB / 기존 개발자센터)·카카오·구글 Places 교차 검증, 재시도·호출 간격·타임아웃 |
| 상호 표시 | 인허가 상호 우선, 인허가 시점에 상호가 없으면(`(상호 없음)`) 지도 POI 상호를 대표 상호로 표시. 표·검색·CSV·Markdown에 동일 적용 |
| 상태 플래그 | `verified` / `pending`(수집 대기) / `manual_needed` / `api_error` / `unconfigured`(미연동) 를 후보·제공자 단위로 표시 |
| 스코어링 | 지도 매칭 30 · 대지 대비 연면적 밀도 25 · 인접 필지 수 25 · `전` 포함 20 = 100점 |
| 저장 | **Firebase Firestore(Spark)** 또는 로컬 JSON 폴백, PNU 기준 **UPSERT(중복 방지)** |
| 시군구 캐시 | `nongji_region_sync/{sigunguCd}` 에 수집 이력 — 같은 시군구는 **24시간에 한 번만** 외부 API 호출, 3분 동시 실행 락, 실패 시 10분 쿨다운 |
| 리포트 | 표 UI · CSV(엑셀 호환 BOM) · Markdown 복사/다운로드 · 인쇄 |

> **수집 방식**: 건축HUB 건축인허가정보는 `sigunguCd`(5자리)와 `bjdongCd`(법정동코드 5자리)가 모두 필요하며
> `bjdongCd="00000"`은 0건이 반환됩니다. 게다가 읍·면 지역의 인허가 건은 **리 단위 법정동코드**로 적재되어 있어
> 읍·면 코드만 조회하면 혁신도시 블록 같은 일부만 잡힙니다. 그래서 `src/lib/config/bjdong.ts`의
> 진천군 90곳(읍·면 7 + 리 83), 음성군 124곳(읍·면 9 + 리 115) 법정동코드를 동시 6개·호출 간격 110ms로 순회합니다.
> 공공데이터포털 초당 요청 제한(429)을 넘지 않도록 슬롯 예약형 리미터를 쓰고, 실패한 곳은 한 번 더 시도합니다.
> 수집 예산 28초·전체 예산 50초(`PIPELINE_TIME_BUDGET_MS`)로 끊어 Vercel Hobby(함수 60초)에서 504가 나지 않게 했습니다.
> 파이프라인 실행 API는 `POST /api/pipeline`, `POST /api/pipeline/run`, `POST /api/run` 세 경로를 모두 지원합니다.
> `GET /api/pipeline`(=`GET /api/run`)은 외부 호출 없이 시군구 캐시 상태(최근 수집·다음 갱신 가능 시각)를 돌려줍니다.
>
> **인접 농지(팜맵) 채우기**: 팜맵은 응답이 1콜당 약 1초라 후보 73건 × (반경 1콜 + 자기 필지 경계 1콜 + 상세 최대 8콜)을
> 함수 60초 한 번에 다 채울 수 없습니다. 파이프라인은 남은 시간 안에서 채우고 나머지를 `pending`(수집 대기)으로 남기며,
> `POST /api/enrich`(대시보드·파이프라인 화면의 **인접 농지 채우기** 버튼)가 45초씩 나눠 이어서 채우고 점수를 다시 계산합니다.
> `GET /api/enrich`는 외부 호출 없이 남은 건수만 알려줍니다.
>
> **출처 표기**: 팜맵은 지적공부상 지목이 아니라 2020~2022년 항공영상 기준 **경작 판독**(01논·02밭·03과수, 04시설 제외)입니다.
> 화면 배지·후보 상세·CSV(`농지출처`)·Markdown 리포트에 `출처: 팜맵 판독`으로 표시합니다.

### 위치 기반 인근 시군구

```bash
# 접속자 좌표 → 현재 시군구 + 인근 시군구(중심까지 거리, 반경 40km·최대 4곳)
GET /api/regions/nearby?lat=36.939&lng=127.690
# → current: 음성군(43770) / nearby: 증평군 18.4km · 충주시 20.1km · 괴산군 22.2km · 진천군 23.5km

# 시군구 코드 → 파이프라인이 순회할 법정동 목록 (읽기 전용, 진단용)
GET /api/regions/lawdongs?code=43745

# 대시보드에서 특정 좌표로 인근 시군구를 보려면 좌표를 붙여 연다 (위치 권한 불필요)
https://nongji-check.vercel.app/?lat=36.939&lng=127.690
```

- 전국 시군구 269곳(기초자치단체 + 일반구)의 5자리 코드·이름·중심 좌표를 `src/lib/config/sigungu-coords.ts`에 담았습니다.
  코드·이름은 행정안전부 법정동코드 전체자료, 좌표는 공개 시군구 경계 폴리곤의 면적중심(WGS84)에서 산출했습니다(임의 좌표 없음).
- 현재 시군구는 카카오 로컬 `coord2regioncode`(법정동 우선)로 판별하며, 키가 없거나 호출이 실패하면 가장 가까운 중심으로 추정합니다.
  위치 좌표는 조회에만 쓰고 저장하지 않습니다. 거리는 시군구 **중심점**까지 직선거리(근사)입니다.
- 진천·음성 외 시군구는 법정동 코드를 공공데이터포털 `StanReginCd`(법정동코드 조회)로 받아 오고(메모리 캐시),
  조회가 안 되면 표준 코드 슬롯 추정으로 동작을 이어 갑니다.
- Vercel Hobby 함수 60초 제한 때문에 한 번 실행에 **2~3개 시군구 이하**를 권장합니다(화면에 안내 표시).
- 좌표 표는 `python3 scripts/build-sigungu-coords.py <경계 기준일 YYYYMMDD>`로 다시 만들 수 있습니다
  (법정동코드 전체자료 + 공개 시군구 경계 폴리곤에서 산출).

## 화면

- `/` — 우선순위 후보 대시보드: 지역/등급/**상호 있음·없음**/검색(상호·지도 상호·주소·PNU) 필터, 기간·평수·반경 실행 조건, 상태 배지,
  후보 클릭 시 **인접 농지 PNU 1:N**·**점수 산출 근거**·제공자별 검증 결과 드로어
- `/reports` — 현장 확인·신고 정리용 표(상호 있음/없음 필터), CSV/Markdown 내보내기, Markdown 클립보드 복사, 인쇄
- `/pipeline` — 단계별 실행 로그(수집→필터→공간 매칭→POI→스코어→저장), 환경변수 연동 상태, 설정 가이드

## 빠른 시작

```bash
npm install
npm run dev          # http://localhost:3000
```

API 키가 없으면 해당 출처는 **미연동(미조회)** 으로 표시되고, 있는 출처만 실데이터로 동작합니다.
가짜 데이터를 만들지 않으므로, 동작 확인에는 각 API 키를 설정하세요. 목업은 테스트에서만 씁니다.

대시보드에서 `지금 실행하기`, 파이프라인 페이지에서 `파이프라인 실행`을 누르면 됩니다.
같은 시군구를 다시 실행해도 24시간 안에는 외부 API를 호출하지 않고 저장된 실데이터를 보여줍니다.

```bash
npm run typecheck    # tsc --noEmit
npm test             # vitest (132 tests)
npm run build        # 프로덕션 빌드
npm start            # 프로덕션 서버
```

## 환경변수

`.env.example`을 `.env.local`로 복사해 채웁니다. **키는 절대 코드/저장소에 커밋하지 마세요.**

| 키 | 필수 | 용도 |
| --- | --- | --- |
| `DATA_GO_KR_API_KEY` | 수집 | 건축HUB 건축인허가정보·건축물대장 + **팜맵 조회 서비스**(인접 농지 판독, 자동승인) |
| `VWORLD_API_KEY` | 선택 | 연속지적도 필지 조회 — **있으면 팜맵보다 우선** 사용 |
| `VWORLD_DOMAIN` | 선택 | VWorld 콘솔 등록 도메인 (기본 `localhost`) |
| `NAVER_API_HUB_CLIENT_ID` / `_SECRET` | 지도 | NAVER API HUB 지역 검색 (**2026-07-31 이후 신규 발급 경로**) |
| `NAVER_CLIENT_ID` / `_SECRET` | 지도 | 기존 openapi.naver.com 지역 검색 (기존 키만 동작) |
| `KAKAO_REST_API_KEY` | 지도 | 카카오 로컬 키워드 검색 + **팜맵 지번→좌표 지오코딩**(주소검색) |
| `GOOGLE_MAPS_API_KEY` | 지도 | Google Places API (New) — 보조 검증, 호출 과금 |
| `FIREBASE_PROJECT_ID` / `FIREBASE_API_KEY` | 저장 | Firestore REST 저장 (Spark 무료 플랜) |
| `FIREBASE_COLLECTION` | 선택 | 기본 `nongji_candidates` |
| `FIREBASE_REGION_SYNC_COLLECTION` | 선택 | 시군구 캐시 컬렉션 기본 `nongji_region_sync` |
| `REGION_SYNC_TTL_HOURS` | 선택 | 시군구 재수집 주기 기본 `24` (최소 10분) |
| `REGION_SYNC_LOCK_MINUTES` | 선택 | 동시 실행 락 유지 기본 `3` |
| `REGION_SYNC_FAILED_RETRY_MINUTES` | 선택 | 수집 실패 후 재시도 대기 기본 `10` |
| `ENRICH_TIME_BUDGET_MS` | 선택 | 인접 농지 채우기 1회 시간 예산 기본 `45000` (최대 55000) |
| `LOCAL_STORE_PATH` | 선택 | 로컬 저장 경로 기본 `.data/candidates.json` |
| `LOCAL_REGION_SYNC_PATH` | 선택 | 로컬 캐시 경로 기본 `.data/region-sync.json` |

키가 일부만 있으면 있는 소스만 실데이터로 쓰고, 나머지는 `미연동(미조회)`/수동 확인으로 표시하며 파이프라인은 멈추지 않습니다.
미연동 항목은 점수에서 0점 처리되므로 순위가 실제보다 낮게 나올 수 있습니다(화면에 안내).

### Firestore 보안 규칙 (개발용)

REST + 웹 API 키 방식이므로 규칙에서 해당 컬렉션 접근을 허용해야 합니다. 공개 데이터만 저장하고,
운영 환경에서는 Firebase Auth 토큰을 붙이거나 서버 전용 규칙으로 좁히세요.

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /nongji_candidates/{docId} {
      allow read, write: if true;   // 개발용 — 운영에서는 인증 규칙으로 교체
    }
    // 시군구 24시간 캐시 (규칙을 열지 않으면 nongji_candidates 로 자동 대체 저장)
    match /nongji_region_sync/{docId} {
      allow read, write: if true;   // 개발용
    }
  }
}
```

## 데이터 흐름

```
건축HUB 건축인허가(허가·신고)  ──┐
건축물대장(면적·용도 보강)      ──┤
                                 ├─► 소규모 근생 필터 ─► PNU 확정
                                 │
팜맵 판독 / VWorld 연속지적도 ─ 반경 25~30m ─┴─► 인접 전·답·과 1:N (자기 필지 제외)
                                            │
네이버/카카오/구글 지도 POI ── 이름·주소·거리 매칭 ─► 검증 상태
                                            │
                                     스코어링(0~100) ─► UPSERT(Firestore/로컬)
```

### 스코어 가중치

| 항목 | 배점 | 기준 |
| --- | ---: | --- |
| 지도 장소 매칭 | 30 | 1곳 12 · 2곳 22 · 3곳 이상 30 |
| 대지 대비 연면적 | 25 | 2.5배↑ 25 · 1.5배↑ 21 · 1.0배↑ 16 · 0.6배↑ 10 · 그 외 4 |
| 인접 전·답·과 필지 수 | 25 | 1→9 · 2→15 · 3→20 · 4↑ 25 |
| `전` 포함 가중 | 20 | 전 20 · 답 12 · 과 6 |

등급: **70점 이상 우선 확인 / 45점 이상 검토 필요 / 그 외 참고**

## 구조

```
src/
  app/
    page.tsx                  대시보드
    reports/page.tsx          리포트
    pipeline/page.tsx         파이프라인 실행·로그
    api/
      pipeline/route.ts       POST 실행
      candidates/route.ts     GET 목록 · DELETE 초기화
      regions/nearby/route.ts GET 좌표 → 현재·인근 시군구
      regions/lawdongs/route.ts GET 시군구 → 법정동 코드 목록
      export/route.ts         CSV/Markdown 다운로드
      config/route.ts         연동 상태·지역·기본값
  components/                 Dashboard · ReportsView · PipelineRunner · CandidateDrawer · UI
  lib/
    adapters/                 수집·필지·POI 어댑터 (live/mock 분리)
      building-permit.ts      건축HUB 인허가·건축물대장
      land-vworld.ts          VWorld 연속지적도·지오코딩
      land-farmmap.ts         팜맵 판독(data.go.kr 15057368) · EPSG:5179 변환 · 경계 거리
      poi/{naver,kakao,google}.ts
    config/                   지역·옵션·환경변수 상태 (sigungu-coords: 전국 시군구 269곳 좌표, bjdong-dynamic: 법정동 동적 조회)
    mock/                     결정적 목업 데이터
    pipeline/runner.ts        6단계 오케스트레이션
    enrich.ts                 인접 농지 이어 채우기(팜맵, 60초 예산·재개 가능)
    store/                    Firestore REST · 로컬 JSON · UPSERT 병합
    report/                   CSV · Markdown
    scoring.ts                순수 스코어 함수
    filter.ts / pnu.ts / date-range.ts / geo.ts
    __tests__/                vitest 167건
```

## 테스트 범위

- 기간 계산(18개월·말일 보정·윤년·경계 포함)
- PNU 생성/파싱/지번 보완
- 소규모 근생 필터(99·661㎡ 경계, 탈락 사유)
- 인접 농지 선택(자기 PNU 제외, 반경·지목 필터, 거리 정렬)
- 스코어링 각 항목 구간·최대 100점·등급 경계
- 로컬 저장소 UPSERT(중복 방지, 최초 수집 시각 보존, 누적 횟수, 영속화, 정렬)
- CSV 이스케이프·BOM, Markdown 리포트, 지도 상호 대표 표시(`대표상호` 열)
- 대표 상호 우선순위(인허가 → 지도 POI)와 상호 유무 필터, 지도 상호 검색
- 파이프라인 통합(목업): 6단계 기록, 필터·기간·반경, 2회 실행 중복 없음
- 네이버 POI: NAVER API HUB/기존 엔드포인트·헤더, 좌표계 처리
- 전국 시군구 269곳 코드·중심 좌표 정합성, 인근 시군구 거리순 선별(반경·개수·대한민국 밖 좌표)
- 카카오 좌표→시군구 판별(법정동 우선·행정동 대체·키 없음), 법정동 동적 조회(정적 우선·캐시·실패 시 추정)
- 팜맵: JSON/XML 분기 파싱(NODATA·필수값·키 오류 봉투), 판독코드 정규화(01→답·02→전·03→과·04 제외), EPSG:5179 변환(실측 좌표 대조), 경계 면적·경계↔경계 거리, 자기 필지·시설·중복 PNU 제외
- 인접 농지 채우기: pending 후보만 처리, 점수 재계산, 누적 수집 횟수 보존, 시군구 범위 제한
- 시군구 캐시: 인접 농지 소스 지문(sourceKey)이 바뀌면 24시간 캐시를 무시하고 다시 수집

## 데이터 출처

- 건축HUB 건축인허가정보 / 건축물대장정보 — 공공데이터포털 (data.go.kr)
- 연속지적도 — VWorld (vworld.kr)
- 팜맵(농경지 전자지도) — 농림수산식품교육문화정보원 「팜 맵 조회 서비스」 (data.go.kr 15057368, 2020~2022 항공영상 판독)
- 지역 검색 — NAVER API HUB (naverapihub.apigw.ntruss.com), 카카오 로컬, Google Places

각 API의 이용약관·호출 한도를 준수해 사용하세요. 지도 API 결과의 저장·가공은 각 제공자 약관을 따릅니다.
