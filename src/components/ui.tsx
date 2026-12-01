import type { ReactNode } from "react";
import type { DataStatus } from "@/lib/types";
import { DATA_STATUS_LABEL, GRADE_LABEL } from "@/lib/constants";
import { VEHICLE_TIER_LABEL, type VehicleTier } from "@/lib/priority";

const statusStyles: Record<DataStatus, string> = {
  verified: "bg-emerald-500/10 text-emerald-300 border-emerald-500/30",
  mock: "bg-amber-500/10 text-amber-300 border-amber-500/30",
  manual_needed: "bg-sky-500/10 text-sky-300 border-sky-500/30",
  api_error: "bg-rose-500/10 text-rose-300 border-rose-500/30",
  unconfigured: "bg-slate-500/10 text-slate-300 border-slate-500/30",
  pending: "bg-amber-500/10 text-amber-300 border-amber-500/30",
};

export function StatusBadge({ status, label }: { status: DataStatus; label?: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${statusStyles[status]}`}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current opacity-80" />
      {label ?? DATA_STATUS_LABEL[status]}
    </span>
  );
}

const gradeStyles = {
  high: "bg-rose-500/12 text-rose-300 border-rose-500/30",
  medium: "bg-amber-500/10 text-amber-300 border-amber-500/30",
  low: "bg-slate-500/10 text-slate-300 border-slate-500/30",
} as const;

export function GradeBadge({ grade }: { grade: "high" | "medium" | "low" }) {
  return (
    <span className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold ${gradeStyles[grade]}`}>
      {GRADE_LABEL[grade]}
    </span>
  );
}

const vehicleStyles: Record<VehicleTier, string> = {
  high: "bg-rose-500/12 text-rose-300 border-rose-500/30",
  medium: "bg-sky-500/10 text-sky-300 border-sky-500/30",
  low: "bg-slate-500/10 text-slate-300 border-slate-500/30",
  unknown: "bg-white/[0.03] text-ink-faint border-line",
};

/** 차량 유입 배지 — 마우스를 올리면 판정 근거(업종)가 보인다. */
export function VehicleBadge({
  tier,
  sector,
  title,
  compact = false,
}: {
  tier: VehicleTier;
  sector?: string | null;
  title?: string;
  compact?: boolean;
}) {
  const label = compact ? VEHICLE_TIER_LABEL[tier].replace("🚗 ", "") : VEHICLE_TIER_LABEL[tier];
  return (
    <span
      title={title ?? (sector ? `차량 유입 판정 근거: ${sector}` : undefined)}
      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium ${vehicleStyles[tier]}`}
    >
      {tier === "high" ? "🚗" : null}
      {label}
    </span>
  );
}

export function ScoreDial({ score, size = 44 }: { score: number; size?: number }) {
  const radius = (size - 6) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - Math.min(100, Math.max(0, score)) / 100);
  const color = score >= 70 ? "#fb7185" : score >= 45 ? "#fbbf24" : "#64748b";

  return (
    <div className="relative inline-flex items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={radius} stroke="#1e2a38" strokeWidth={4} fill="none" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          stroke={color}
          strokeWidth={4}
          fill="none"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          strokeLinecap="round"
        />
      </svg>
      <span className="mono absolute text-[11px] font-semibold" style={{ color }}>
        {score}
      </span>
    </div>
  );
}

export function StatCard({
  label,
  value,
  hint,
  accent = "default",
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  accent?: "default" | "brand" | "danger" | "amber";
}) {
  const accentClass =
    accent === "brand"
      ? "text-emerald-300"
      : accent === "danger"
        ? "text-rose-300"
        : accent === "amber"
          ? "text-amber-300"
          : "text-ink";
  return (
    <div className="panel px-4 py-4">
      <div className="text-[11px] font-medium uppercase tracking-wider text-ink-faint">{label}</div>
      <div className={`mono mt-2 text-2xl font-semibold ${accentClass}`}>{value}</div>
      {hint ? <div className="mt-1 text-[11px] text-ink-faint">{hint}</div> : null}
    </div>
  );
}

export function Progress({ value, max, color }: { value: number; max: number; color?: string }) {
  const pct = max > 0 ? Math.round((value / max) * 100) : 0;
  const bg = color ?? (pct >= 80 ? "#fb7185" : pct >= 50 ? "#fbbf24" : "#34d399");
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
      <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, backgroundColor: bg }} />
    </div>
  );
}

export function LandStatusNote({
  landStatus,
  sourceLabel,
  className = "",
}: {
  landStatus?: DataStatus;
  /** "팜맵 판독" · "연속지적도" */
  sourceLabel?: string;
  className?: string;
}) {
  if (landStatus === "verified") return null;
  const source = sourceLabel ?? "인접 농지";
  const text =
    landStatus === "api_error"
      ? `인접 농지(${source}): 조회 실패 — 수동 확인 필요`
      : landStatus === "mock"
        ? "인접 농지: 테스트 목업 값 (실제 필지 아님)"
        : landStatus === "pending"
          ? `인접 농지(${source}): 수집 대기 — '인접 농지 채우기'로 이어서 조회합니다`
          : `인접 농지(${source}): 소스 미연동으로 미조회 (건축인허가·카카오 실영업은 100% 실데이터)`;
  return (
    <p className={`text-[11px] leading-relaxed text-ink-faint ${className}`}>
      {text}
    </p>
  );
}

export function Spinner({ size = 16 }: { size?: number }) {
  return (
    <span
      className="inline-block animate-spin rounded-full border-2 border-slate-600 border-t-emerald-400"
      style={{ width: size, height: size }}
    />
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 px-6 py-16 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-line bg-panel-soft text-2xl">🌾</div>
      <div className="text-base font-semibold text-ink">{title}</div>
      <p className="max-w-md text-sm leading-relaxed text-ink-dim">{description}</p>
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}

export function SectionLabel({ children }: { children: ReactNode }) {
  return <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-faint">{children}</div>;
}
