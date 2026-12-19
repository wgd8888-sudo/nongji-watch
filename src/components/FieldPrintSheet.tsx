"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { Candidate } from "@/lib/types";
import type { FieldNote } from "@/lib/field-notes";
import { complaintRecordText, fieldPhotosOf } from "@/lib/field-notes";
import type { FieldReport } from "@/lib/field-report";
import { EPEOPLE_URL } from "@/lib/field-report";
import { GRADE_LABEL } from "@/lib/constants";
import { floorTextOf, formatDateTime, formatNumber } from "@/lib/format";
import { regionContactNote } from "@/lib/region-contacts";
import { vehicleProfileOf } from "@/lib/priority";

/**
 * 후보 상세 드로어의 “인쇄 / PDF 저장” 전용 문서.
 *
 * 화면(다크 테마·스크롤 패널)은 인쇄에 그대로 쓰기 어려워, 인쇄용 문서를 `document.body`에
 * 따로 붙이고 `@media print`에서 나머지 화면을 모두 숨긴다(`body.nongji-print-field`).
 * 브라우저의 “PDF로 저장”을 고르면 이 문서가 그대로 PDF가 된다(서버 왕복·과금 없음).
 */
export function FieldPrintSheet({
  candidate,
  report,
  note,
}: {
  candidate: Candidate;
  report: FieldReport;
  note: FieldNote;
}) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted) return null;

  const vehicle = vehicleProfileOf(candidate);
  const contactNote = regionContactNote(report.draft.contact);
  const address =
    candidate.address?.trim() ||
    [candidate.sigunguName, candidate.legalDongName, candidate.jibun].filter(Boolean).join(" ");
  const checked = new Set(note.checkedKeys);
  const photos = fieldPhotosOf(note);
  const complaintText = complaintRecordText(note);

  return createPortal(
    <div className="field-print-root">
      <header className="print-head">
        <p className="print-kicker">농지워치 · 공개 데이터 교차 분석 · 현장 확인 보조 자료</p>
        <h1 className="print-h1">현장 확인 · 민원 초안</h1>
        <p className="print-meta">
          {candidate.sigunguName} {candidate.legalDongName} {candidate.jibun}
          {report.name && report.name !== "(상호 없음)" ? ` (${report.name})` : ""}
        </p>
        <p className="print-meta">
          생성 {formatDateTime(report.generatedAt)} (KST) · 후보 {candidate.sigunguName}{" "}
          {candidate.legalDongName} {candidate.jibun}
        </p>
      </header>

      <section className="print-section">
        <h2 className="print-h2">1. 대상 요약</h2>
        <table className="print-table">
          <tbody>
            <tr>
              <th>주소</th>
              <td>{address}</td>
            </tr>
            <tr>
              <th>상호</th>
              <td>{report.name}</td>
            </tr>
            <tr>
              <th>용도</th>
              <td>
                {candidate.mainUseName}
                {candidate.detailUseName ? ` / ${candidate.detailUseName}` : ""}
              </td>
            </tr>
            <tr>
              <th>인허가</th>
              <td>
                {candidate.permitType} {candidate.permitDate}
              </td>
            </tr>
            <tr>
              <th>면적</th>
              <td>
                대지 {formatNumber(candidate.platAreaM2, 1)}㎡ ({formatNumber(candidate.platAreaPyeong, 1)}평) ·
                건축 {formatNumber(candidate.buildingAreaM2, 1)}㎡ · 연면적{" "}
                {formatNumber(candidate.totalFloorAreaM2, 1)}㎡
                {floorTextOf(candidate.floorCount) ? ` · ${floorTextOf(candidate.floorCount)}` : ""}
              </td>
            </tr>
            <tr>
              <th>PNU</th>
              <td>{candidate.pnu ?? "-"}</td>
            </tr>
            <tr>
              <th>점수·등급</th>
              <td>
                {candidate.score.score}점 ({GRADE_LABEL[candidate.score.grade]})
              </td>
            </tr>
            <tr>
              <th>차량 유입</th>
              <td>
                {vehicle.label}
                {vehicle.sector ? ` · ${vehicle.sector}` : ""}
              </td>
            </tr>
            <tr>
              <th>인접 농지</th>
              <td>{report.notes[0]}</td>
            </tr>
            {report.risk ? (
              <tr>
                <th>인접 정황</th>
                <td>
                  {report.risk.text} — {report.risk.detail}
                </td>
              </tr>
            ) : null}
            <tr>
              <th>지도</th>
              <td className="print-url">{report.links.mapUrl ?? "-"}</td>
            </tr>
          </tbody>
        </table>
      </section>

      <section className="print-section">
        <h2 className="print-h2">2. 현장 방문 기록</h2>
        <table className="print-table">
          <tbody>
            <tr>
              <th>방문일</th>
              <td>{note.visitDate ?? "미기재"}</td>
            </tr>
            <tr>
              <th>동시 주차</th>
              <td>
                {note.parkingCount
                  ? `${note.parkingCount}${/^\d+$/.test(note.parkingCount) ? "대" : ""}`
                  : "미기재"}
              </td>
            </tr>
            <tr>
              <th>체크 항목</th>
              <td>
                {note.checkedKeys.length}/{report.checklist.length}
              </td>
            </tr>
            <tr>
              <th>기록 저장</th>
              <td>{note.updatedAt ? `${formatDateTime(note.updatedAt)} (KST)` : "-"}</td>
            </tr>
            <tr>
              <th>첨부 사진</th>
              <td>{photos.length > 0 ? `${photos.length}장` : "없음"}</td>
            </tr>
            <tr>
              <th>민원 접수</th>
              <td>{complaintText ?? "미접수"}</td>
            </tr>
            <tr>
              <th>현장 메모</th>
              <td className="print-pre">{note.memo ?? "없음"}</td>
            </tr>
          </tbody>
        </table>
        {photos.length > 0 ? (
          <div className="print-photos">
            <ul className="print-photo-grid">
              {photos.map((photo, index) => (
                <li key={photo.id} className="print-photo">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={photo.dataUrl} alt={`현장 사진 ${index + 1} — ${photo.name}`} />
                  <span className="print-photo-cap">
                    사진 {index + 1}. {photo.name}
                    {photo.takenAt ? ` · ${formatDateTime(photo.takenAt)}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </section>

      <section className="print-section">
        <h2 className="print-h2">3. 현장 확인 체크리스트</h2>
        <p className="print-hint">{report.visitTip}</p>
        {report.checklistGroups.map((group) => (
          <div key={group.group} className="print-group">
            <h3 className="print-h3">{group.group}</h3>
            <ul className="print-list">
              {group.items.map((item) => (
                <li key={item.key} className="print-check">
                  <span className="print-box">{checked.has(item.key) ? "☑" : "☐"}</span>
                  <span>
                    {item.label}
                    {item.emphasis ? " ⚠️ 중점" : ""}
                    {item.hint ? <span className="print-hint"> — {item.hint}</span> : null}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </section>

      <section className="print-section print-avoid-break">
        <h2 className="print-h2">4. 지자체 확인 요청(민원) 초안</h2>
        <table className="print-table">
          <tbody>
            <tr>
              <th>수신</th>
              <td>
                {report.draft.agency}
                {contactNote ? ` — ${contactNote}` : ""}
              </td>
            </tr>
            <tr>
              <th>제목</th>
              <td>{report.draft.title}</td>
            </tr>
            <tr>
              <th>제출</th>
              <td className="print-url">
                국민신문고 {EPEOPLE_URL} (또는 관할 시군구청 민원실)
              </td>
            </tr>
          </tbody>
        </table>
        <div className="print-draft">{report.draft.body}</div>
      </section>

      <footer className="print-foot">
        <p>
          ※ 이 문서는 공개 데이터(건축인허가·건축물대장·인접 농지·지도 POI) 교차 분석으로 만든 현장 확인 보조
          자료입니다. 위반 여부를 확정하지 않으며, 확인 결과는 관할 행정청의 사실관계 확인으로 정리됩니다.
        </p>
        <p>
          ※ 인접 농지는 팜맵 항공영상 판독값(2020~2022)일 수 있어 지적공부상 지목과 다를 수 있습니다. 제출 전
          지적도(토지이음)로 다시 확인하세요.
        </p>
      </footer>
    </div>,
    document.body,
  );
}
