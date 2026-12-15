"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { formatDateTime } from "@/lib/format";
import {
  FIELD_SHEET_CHECK_BOXES,
  fieldSheetPageLabelOf,
  fieldSheetPagesOf,
  fieldSheetSummaryText,
  type FieldSheetRow,
} from "@/lib/field-sheet";

/**
 * `/reports` 의 “목록 점검표 인쇄 / PDF” 전용 문서.
 *
 * 지금 화면의 필터·동선·정렬 그대로 후보를 A4 여러 장에 깔아, 현장에서 손으로 체크하며
 * 돌 수 있게 한다. 후보 1건짜리 드로어 인쇄물(`FieldPrintSheet`, `body.nongji-print-field`)과
 * 겹치지 않도록 body 클래스(`nongji-print-list`)와 문서 루트(`.field-list-print-root`)를 따로 쓴다.
 * 브라우저의 “PDF로 저장”을 고르면 이 문서가 그대로 PDF가 된다(서버 왕복·과금 없음).
 */
export function FieldListPrintSheet({
  open,
  rows,
  filterLabels,
  generatedAt,
  onDone,
  rowsPerPage,
}: {
  open: boolean;
  rows: readonly FieldSheetRow[];
  filterLabels: string[];
  generatedAt: string;
  onDone?: () => void;
  rowsPerPage?: number;
}) {
  const [mounted, setMounted] = useState(false);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (!open || !mounted) return;
    document.body.classList.add("nongji-print-list");
    const finish = () => {
      document.body.classList.remove("nongji-print-list");
      doneRef.current?.();
    };
    window.addEventListener("afterprint", finish);
    // 인쇄 문서가 DOM에 붙은 다음 프레임에 인쇄 대화상자를 연다.
    const timer = window.setTimeout(() => window.print(), 80);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("afterprint", finish);
      document.body.classList.remove("nongji-print-list");
    };
  }, [open, mounted]);

  if (!mounted || !open) return null;

  const pages = fieldSheetPagesOf(rows, rowsPerPage);
  if (pages.length === 0) return null;

  const summary = fieldSheetSummaryText(rows);
  const filterText = filterLabels.length > 0 ? filterLabels.join(" · ") : "전체 등급 · 전체 지역 · 전체 동선";

  return createPortal(
    <div className="field-list-print-root">
      {pages.map((page) => (
        <section key={page.page} className="sheet-page">
          <header className="sheet-head">
            <div>
              <p className="sheet-kicker">농지워치 · 공개 데이터 교차 분석 · 현장 확인 보조 자료</p>
              <h1 className="sheet-h1">농지법 위반 후보 — 방문 동선 점검표</h1>
            </div>
            <p className="sheet-page-no">{fieldSheetPageLabelOf(page)}</p>
          </header>
          <p className="sheet-meta">
            생성 {formatDateTime(generatedAt)} (KST) · {summary}
          </p>
          <p className="sheet-meta">
            필터: {filterText} · 정렬·동선 포함 지금 화면 순서
          </p>

          <table className="sheet-table">
            <thead>
              <tr>
                <th className="sheet-col-no">#</th>
                <th className="sheet-col-name">상호 · 지번</th>
                <th className="sheet-col-score">점수</th>
                <th className="sheet-col-vehicle">차량</th>
                <th className="sheet-col-risk">인접 정황</th>
                <th className="sheet-col-coord">좌표</th>
                <th className="sheet-col-visit">방문</th>
                <th className="sheet-col-check">현장 체크</th>
              </tr>
            </thead>
            <tbody>
              {page.rows.map((row) => (
                <tr key={row.id}>
                  <td className="sheet-no">{row.no}</td>
                  <td>
                    <span className="sheet-name">
                      {row.name}
                      {row.nameSource === "poi" ? <span className="sheet-tag">지도</span> : null}
                    </span>
                    <span className="sheet-place">{row.placeText}</span>
                  </td>
                  <td className="sheet-score">
                    {row.score}
                    <span className="sheet-grade">{row.gradeLabel}</span>
                  </td>
                  <td>{row.vehicleText}</td>
                  <td>
                    {row.adjacentText ? (
                      <>
                        <span className="sheet-risk">{row.adjacentText}</span>
                        {row.adjacentDetail ? <span className="sheet-sub">{row.adjacentDetail}</span> : null}
                      </>
                    ) : (
                      <span className="sheet-none">-</span>
                    )}
                  </td>
                  <td className="sheet-coord">{row.coordText ?? "-"}</td>
                  <td className={row.visited ? "sheet-visited" : row.checkedOnly ? "sheet-checked" : "sheet-none"}>
                    {row.visitText}
                  </td>
                  <td className="sheet-check">
                    {FIELD_SHEET_CHECK_BOXES.map((box) => (
                      <span key={box.key} className="sheet-box">
                        <span className="sheet-boxy">☐</span>
                        {row.emphasisKeys.includes(box.key) ? <span className="sheet-warn">⚠</span> : null}
                        {box.label}
                      </span>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <footer className="sheet-foot">
            <span>
              ※ 공개 데이터(건축인허가·건축물대장·인접 농지·지도 POI) 교차 분석 결과로 위반 여부를 단정하지 않습니다.
            </span>
            <span>
              ⚠ = 인접 정황상 중점 확인 · ☐ 는 현장에서 직접 표시 · 17항목 전체 체크리스트는 후보를 눌러
              “🖨 인쇄 / PDF 저장”을 쓰세요.
            </span>
          </footer>
        </section>
      ))}
    </div>,
    document.body,
  );
}
