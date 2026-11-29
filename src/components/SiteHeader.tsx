"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import type { DataMode } from "@/lib/types";

const NAV = [
  { href: "/", label: "대시보드" },
  { href: "/reports", label: "리포트" },
  { href: "/pipeline", label: "파이프라인" },
];

interface ConfigResponse {
  dataMode: DataMode;
  landStatus?: "live" | "unconfigured";
  parcelSource?: { kind: "vworld" | "farmmap" | null; name: string; label: string; live: boolean };
  store: { kind: string; name: string };
}

export function SiteHeader() {
  const pathname = usePathname();
  const [config, setConfig] = useState<ConfigResponse | null>(null);

  useEffect(() => {
    let alive = true;
    fetch("/api/config")
      .then((r) => r.json())
      .then((data: ConfigResponse) => {
        if (alive) setConfig(data);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  const live = config?.dataMode === "live";
  const landTag =
    config?.parcelSource?.kind === "farmmap"
      ? "농지 팜맵 판독"
      : config?.parcelSource?.kind === "vworld"
        ? "농지 연속지적도"
        : "농지 미연동";
  const label =
    config === null
      ? "확인 중"
      : config.dataMode === "live"
        ? `실데이터 · ${landTag}`
        : config.dataMode === "mixed"
          ? config.landStatus === "unconfigured"
            ? "실데이터 · 농지 미연동"
            : `일부 실데이터 · ${landTag}`
          : config.dataMode === "mock"
            ? "목업(테스트)"
            : "실데이터 미연동";

  return (
    <header className="sticky top-0 z-30 border-b border-line-soft bg-canvas/80 backdrop-blur-xl">
      <div className="mx-auto flex h-16 w-full max-w-[1680px] items-center gap-6 px-5 lg:px-8">
        <Link href="/" className="flex items-center gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-300">
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.7">
              <path d="M4 20c0-6 5-11 16-12" strokeLinecap="round" />
              <path d="M4 20c6 0 11-5 12-16" strokeLinecap="round" />
              <path d="M9 15c2 0 4-1 5-3" strokeLinecap="round" />
            </svg>
          </span>
          <span className="leading-tight">
            <span className="block text-[15px] font-semibold tracking-tight text-ink">농지워치</span>
            <span className="block text-[11px] text-ink-faint">농지법 위반 포상 후보 선별</span>
          </span>
        </Link>

        <nav className="flex items-center gap-1">
          {NAV.map((item) => {
            const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`rounded-lg px-3 py-1.5 text-[13px] font-medium transition-colors ${
                  active
                    ? "bg-white/[0.06] text-ink"
                    : "text-ink-dim hover:bg-white/[0.03] hover:text-ink"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="ml-auto flex items-center gap-3">
          <span
            className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-[11px] font-medium ${
              config === null
                ? "border-line text-ink-faint"
                : live
                  ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                  : "border-amber-500/30 bg-amber-500/10 text-amber-300"
            }`}
            title={config ? `저장소: ${config.store.name}` : "환경 확인 중"}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${live ? "bg-emerald-400" : "bg-amber-400"} ${config === null ? "pulse-dot" : ""}`} />
            {label}
          </span>
          <Link
            href="/pipeline"
            className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-[12px] font-semibold text-emerald-300 transition-colors hover:bg-emerald-500/20"
          >
            파이프라인 실행
          </Link>
        </div>
      </div>
    </header>
  );
}
