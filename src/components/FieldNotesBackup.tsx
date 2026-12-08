"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  FIELD_NOTES_EVENT,
  buildFieldNotesBackup,
  countFieldNotes,
  fieldNotesBackupFileName,
  mergeFieldNotes,
  notifyFieldNotesChanged,
  parseFieldNotesBackup,
  readFieldNotes,
  writeFieldNotesDetailed,
} from "@/lib/field-notes";
import { photoStorageErrorText } from "@/lib/field-photos";

type Status = { kind: "ok" | "error"; text: string } | null;

/**
 * 현장 기록 백업 내보내기 / 가져오기 (브라우저 localStorage ↔ `.json` 파일)
 *
 * - 브라우저 저장소를 지우거나 다른 기기에서 이어서 쓸 때를 위한 백업이다. 서버·DB·과금 없음.
 * - 가져오기는 기존 기록과 병합하며, 파일이 더 최신인 기록만 덮어쓴다(`mergeFieldNotes`).
 * - 저장 후 `FIELD_NOTES_EVENT`를 쏘아 열려 있는 드로어가 새 기록을 다시 읽게 한다.
 */
export function FieldNotesBackup({ compact = false }: { compact?: boolean }) {
  const [count, setCount] = useState<number | null>(null);
  const [status, setStatus] = useState<Status>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const refresh = useCallback(() => {
    setCount(countFieldNotes(readFieldNotes()));
  }, []);

  useEffect(() => {
    refresh();
    const handler = () => refresh();
    window.addEventListener(FIELD_NOTES_EVENT, handler);
    window.addEventListener("storage", handler);
    return () => {
      window.removeEventListener(FIELD_NOTES_EVENT, handler);
      window.removeEventListener("storage", handler);
    };
  }, [refresh]);

  useEffect(() => {
    if (!status || status.kind === "error") return;
    const timer = setTimeout(() => setStatus(null), 8000);
    return () => clearTimeout(timer);
  }, [status]);

  const downloadBackup = () => {
    const notes = readFieldNotes();
    const exportedAt = new Date().toISOString();
    if (countFieldNotes(notes) === 0) {
      setStatus({ kind: "error", text: "내보낼 현장 기록이 없습니다." });
      return;
    }
    const blob = new Blob([buildFieldNotesBackup(notes, exportedAt)], {
      type: "application/json;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = fieldNotesBackupFileName(exportedAt);
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    setStatus({ kind: "ok", text: `기록 ${countFieldNotes(notes)}건을 내보냈습니다.` });
  };

  const importBackup = async (file: File) => {
    let text = "";
    try {
      text = await file.text();
    } catch {
      setStatus({ kind: "error", text: "파일을 읽지 못했습니다." });
      return;
    }
    const parsed = parseFieldNotesBackup(text);
    if (parsed.error) {
      setStatus({ kind: "error", text: parsed.error });
      return;
    }
    if (parsed.parsed === 0) {
      setStatus({ kind: "error", text: "가져올 기록이 없습니다." });
      return;
    }
    const existing = readFieldNotes();
    const existingCount = countFieldNotes(existing);
    if (existingCount > 0) {
      const ok = window.confirm(
        `이 브라우저에 저장된 현장 기록 ${existingCount}건과 병합합니다.\n` +
          `가져온 파일이 더 최신인 기록만 덮어쓰고, 나머지는 그대로 둡니다.\n계속할까요?`,
      );
      if (!ok) return;
    }
    const { notes, stats } = mergeFieldNotes(existing, parsed.notes);
    const saved = writeFieldNotesDetailed(notes);
    if (!saved.ok) {
      setStatus({
        kind: "error",
        text: `${photoStorageErrorText(saved.reason ?? "unknown")} (기존 기록은 그대로 남아 있습니다.)`,
      });
      return;
    }
    setCount(countFieldNotes(notes));
    notifyFieldNotesChanged();
    const parts = [`추가 ${stats.added}`, `갱신 ${stats.updated}`, `유지 ${stats.kept}`];
    if (stats.merged > 0) parts.push(`병합 ${stats.merged}`);
    if (parsed.skipped > 0) parts.push(`건너뜀 ${parsed.skipped}`);
    setStatus({ kind: "ok", text: `가져오기 완료 — ${parts.join(" · ")}` });
  };

  const label = count === null ? "현장 기록" : `현장 기록 ${count}건`;

  return (
    <div className={`flex flex-wrap items-center gap-1.5 ${compact ? "" : "no-print"}`}>
      <span
        className="text-[10.5px] text-ink-faint"
        title="이 브라우저에 저장된 현장 방문 기록(체크·방문일·주차·메모)입니다."
      >
        {label}
      </span>
      <button
        type="button"
        onClick={downloadBackup}
        disabled={count === 0}
        className="rounded-lg border border-line px-2.5 py-1.5 text-[11.5px] font-medium text-ink-dim hover:bg-white/5 hover:text-ink disabled:opacity-40"
        title="현장 기록을 JSON 파일로 내려받습니다 (브라우저를 지우거나 다른 기기로 옮길 때)"
      >
        ⤓ 기록 백업
      </button>
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        className="rounded-lg border border-line px-2.5 py-1.5 text-[11.5px] font-medium text-ink-dim hover:bg-white/5 hover:text-ink"
        title="백업 JSON을 불러와 지금 기록과 병합합니다 (최신 기록 우선)"
      >
        ⤒ 가져오기
      </button>
      <input
        ref={inputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void importBackup(file);
        }}
      />
      {status ? (
        <span
          className={`max-w-[320px] text-[10.5px] leading-snug ${
            status.kind === "error" ? "text-rose-300" : "text-emerald-300"
          }`}
          title={status.text}
        >
          {status.text}
        </span>
      ) : null}
    </div>
  );
}
