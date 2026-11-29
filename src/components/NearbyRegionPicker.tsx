"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Spinner } from "./ui";

interface NearbyRegionItem {
  code: string;
  name: string;
  sido: string;
  distanceKm: number;
}

interface NearbyResponse {
  ok: boolean;
  located: boolean;
  source?: "kakao" | "approx" | "code";
  reason?: string;
  error?: string;
  message?: string;
  current: (NearbyRegionItem & { dongName?: string | null; detectedBy?: string }) | null;
  nearby: NearbyRegionItem[];
  approximated?: boolean;
  extended?: boolean;
  radiusKm?: number;
  fallback?: { code: string; name: string; sido: string }[];
}

interface Props {
  /** 현재 선택된 시군구 코드 (파이프라인 실행 대상) */
  selected: string[];
  /** 선택 변경 (없으면 빈 배열) */
  onChange: (codes: string[]) => void;
  /** 한 번에 실행하기를 권장하는 최대 개수 (Vercel Hobby 60초 제한) */
  recommendedMax?: number;
  /** 선택된 지역 이름을 화면에서 쓰기 위해 알려준다 */
  onRegionsKnown?: (regions: { code: string; name: string; sido: string }[]) => void;
  /** 위치를 쓰지 못할 때 보여줄 기본 지역 (진천·음성) */
  defaultRegions?: { code: string; name: string; sido?: string }[];
  compact?: boolean;
}

const GEO_ERROR: Record<number, string> = {
  1: "위치 권한이 거부되었습니다. 브라우저 주소창의 위치 권한을 허용하면 다시 시도할 수 있습니다.",
  2: "현재 위치를 확인할 수 없습니다. 잠시 후 다시 시도해 주세요.",
  3: "위치 확인이 시간을 초과했습니다. 다시 시도해 주세요.",
};

/**
 * 📍 접속자 위치 기반 인근 시군구 선택기.
 *
 * 브라우저 `navigator.geolocation`으로 좌표를 받아 `/api/regions/nearby`에 보내고,
 * 확인된 현재 시군구와 거리순 인근 시군구를 선택 가능한 칩으로 보여준다.
 * 위치 좌표는 이 요청에만 쓰고 어디에도 저장하지 않는다.
 */
export function NearbyRegionPicker({
  selected,
  onChange,
  recommendedMax = 3,
  onRegionsKnown,
  defaultRegions = [],
  compact = false,
}: Props) {
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<NearbyResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const notified = useRef<string>("");

  useEffect(() => {
    if (!result) return;
    const known = [
      ...(result.current ? [{ code: result.current.code, name: result.current.name, sido: result.current.sido }] : []),
      ...result.nearby.map((item) => ({ code: item.code, name: item.name, sido: item.sido })),
    ];
    const key = known.map((item) => item.code).join(",");
    if (key && key !== notified.current) {
      notified.current = key;
      onRegionsKnown?.(known);
    }
  }, [result, onRegionsKnown]);

  /** 좌표로 현재·인근 시군구를 조회한다 (위치 권한 성공 시점과 좌표 딥링크에서 함께 사용). */
  const lookup = useCallback(
    async (lat: number, lng: number, options: { autoSelect?: boolean } = {}) => {
      setCoords({ lat, lng });
      try {
        const response = await fetch(`/api/regions/nearby?lat=${lat.toFixed(5)}&lng=${lng.toFixed(5)}`, {
          cache: "no-store",
        });
        const data = (await response.json()) as NearbyResponse;
        setResult(data);
        if (data.current) {
          // 현재 시군구는 기본으로 켜 두고(기존 선택은 유지), 인근은 사용자가 고른다.
          if (!selected.includes(data.current.code)) onChange([...selected, data.current.code]);
          setError(
            data.source === "approx"
              ? "현재 시군구를 카카오 지역 조회로 확정하지 못해 가장 가까운 시군구로 추정했습니다."
              : null,
          );
        } else {
          setError(data.message ?? data.error ?? "현재 위치의 시군구를 확인하지 못했습니다.");
        }
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : "인근 시군구 조회에 실패했습니다.");
      }
    },
    [onChange, selected],
  );

  const locate = useCallback(() => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setError("이 브라우저에서는 위치 정보를 지원하지 않습니다. 아래 지역 칩으로 직접 선택하세요.");
      return;
    }
    setLoading(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        await lookup(position.coords.latitude, position.coords.longitude);
        setLoading(false);
      },
      (geoError) => {
        setLoading(false);
        setError(GEO_ERROR[geoError.code] ?? "위치를 가져오지 못했습니다.");
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 },
    );
  }, [lookup]);

  // `?lat=&lng=`로 좌표를 넘기면 위치 권한 없이 그 좌표로 조회한다(지역 딥링크·확인용).
  const deepLinked = useRef(false);
  useEffect(() => {
    if (deepLinked.current || typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const lat = Number(params.get("lat"));
    const lng = Number(params.get("lng"));
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) return;
    deepLinked.current = true;
    setLoading(true);
    void lookup(lat, lng).finally(() => setLoading(false));
  }, [lookup]);

  const toggle = (code: string) => {
    onChange(selected.includes(code) ? selected.filter((value) => value !== code) : [...selected, code]);
  };

  const chips = [
    ...(result?.current ? [{ ...result.current, isCurrent: true }] : []),
    ...(result?.nearby ?? []).map((item) => ({ ...item, isCurrent: false })),
  ];

  const fallbackChips = result?.fallback?.length ? result.fallback : defaultRegions;
  const overRecommended = selected.length > recommendedMax;

  return (
    <div className={compact ? "" : "panel px-4 py-3"}>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={locate}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 py-1.5 text-[12px] font-semibold text-sky-300 transition-colors hover:bg-sky-500/20 disabled:opacity-60"
        >
          {loading ? <Spinner size={12} /> : <span>📍</span>}
          {loading ? "위치 확인 중" : "내 위치로 인근 시군구 찾기"}
        </button>
        <StatusText result={result} coords={coords} />
      </div>

      {chips.length > 0 ? (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {chips.map((chip) => {
            const active = selected.includes(chip.code);
            return (
              <button
                key={chip.code}
                type="button"
                onClick={() => toggle(chip.code)}
                title={`${chip.sido} ${chip.name} · ${chip.code}`}
                className={`rounded-full border px-2.5 py-1 text-[11.5px] transition-colors ${
                  active
                    ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-200"
                    : "border-line text-ink-faint hover:text-ink-dim"
                }`}
              >
                {chip.isCurrent ? "현재 " : ""}
                {chip.name}
                <span className="ml-1 text-[10px] opacity-70">
                  {chip.isCurrent ? "" : `${chip.distanceKm}km`}
                </span>
              </button>
            );
          })}
        </div>
      ) : null}

      {chips.length === 0 && error !== null && fallbackChips.length > 0 ? (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <span className="text-[10.5px] text-ink-faint">기본 지역</span>
          {fallbackChips.map((region) => (
            <button
              key={region.code}
              type="button"
              onClick={() => toggle(region.code)}
              className={`rounded-full border px-2.5 py-1 text-[11.5px] ${
                selected.includes(region.code)
                  ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-200"
                  : "border-line text-ink-faint hover:text-ink-dim"
              }`}
            >
              {region.name}
            </button>
          ))}
        </div>
      ) : null}

      {chips.length > 0 ? (
        <p className="mt-2 text-[10.5px] leading-relaxed text-ink-faint">
          거리는 시군구 중심까지 직선거리입니다. 한 번 실행에 {recommendedMax}개 이하를 권장합니다
          (무료 플랜 함수 60초 제한). 위치 좌표는 이 조회에만 쓰고 저장하지 않습니다.
        </p>
      ) : null}

      {overRecommended ? (
        <p className="mt-1.5 text-[11px] text-amber-300">
          {selected.length}개 지역이 선택되었습니다. {recommendedMax}개를 넘으면 수집 시간이 모자라 일부 지역이
          건너뛰어질 수 있습니다.
        </p>
      ) : null}

      {error ? <p className="mt-2 text-[11px] text-amber-300/90">{error}</p> : null}
    </div>
  );
}

function StatusText({
  result,
  coords,
}: {
  result: NearbyResponse | null;
  coords: { lat: number; lng: number } | null;
}) {
  if (!result?.current) return null;
  const parts = [`${result.current.sido} ${result.current.name}`];
  if (result.current.dongName) parts.push(result.current.dongName);
  const text = parts.join(" ");
  return (
    <span className="text-[11px] text-ink-faint">
      {text}
      {result.source === "approx" ? " (추정)" : ""}
      {coords ? ` · ${coords.lat.toFixed(3)}, ${coords.lng.toFixed(3)}` : ""}
    </span>
  );
}
