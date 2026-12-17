/**
 * 후보 상세 드로어의 이전/다음 이동.
 *
 * 현장 점검에서는 드로어를 열어 한 건씩 확인하고 체크를 남긴다. 그때마다 드로어를 닫고
 * 목록으로 돌아가 다음 행을 찾는 일을 없애려고, **지금 화면에 보이는(필터·정렬된) 목록**을
 * 그대로 받아 순서를 계산한다. 목록에 없는 후보(필터가 바뀐 뒤)면 이동 정보를 주지 않는다.
 *
 * 서버 호출·과금 없음: 순수 함수만 둔다.
 */

export interface DrawerNavigationPosition {
  /** 1부터 시작하는 지금 위치 */
  index: number;
  /** 지금 목록의 전체 건수 */
  total: number;
  /** 이전·다음 후보 ID (없으면 null) */
  prevId: string | null;
  nextId: string | null;
  /** 처음/마지막인지 */
  hasPrev: boolean;
  hasNext: boolean;
  /** 화면 표기 `3 / 73` */
  label: string;
}

/** `3 / 73` — 총 건수가 0이면 `- / 0` */
export function drawerPositionLabelOf(index: number, total: number): string {
  const safeTotal = Number.isFinite(total) && total > 0 ? Math.floor(total) : 0;
  if (safeTotal === 0) return "- / 0";
  const safeIndex = Number.isFinite(index) ? Math.min(Math.max(Math.floor(index), 1), safeTotal) : 1;
  return `${safeIndex} / ${safeTotal}`;
}

/**
 * 지금 목록에서 후보의 위치와 이전/다음 ID를 구한다.
 * - 목록이 비었거나 후보 ID가 없거나 목록에 없으면 null (이동 버튼을 그리지 않는다)
 * - 후보 ID가 목록에 두 번 있어도 첫 번째 위치를 쓴다 (정렬 결과는 ID가 유일하다)
 */
export function drawerPositionOf(
  list: readonly { id: string }[],
  currentId: string | null | undefined,
): DrawerNavigationPosition | null {
  if (!currentId || list.length === 0) return null;
  const index = list.findIndex((item) => item.id === currentId);
  if (index < 0) return null;
  const prevId = index > 0 ? list[index - 1].id : null;
  const nextId = index < list.length - 1 ? list[index + 1].id : null;
  return {
    index: index + 1,
    total: list.length,
    prevId,
    nextId,
    hasPrev: prevId !== null,
    hasNext: nextId !== null,
    label: drawerPositionLabelOf(index + 1, list.length),
  };
}

/** 이전/다음으로 넘어갈 후보 ID (끝이면 null) */
export function drawerStepIdOf(
  list: readonly { id: string }[],
  currentId: string | null | undefined,
  step: "prev" | "next",
): string | null {
  const position = drawerPositionOf(list, currentId);
  if (!position) return null;
  return step === "prev" ? position.prevId : position.nextId;
}

/** 키보드 화살표를 받아도 되는지 판단할 때 보는 대상 (DOM Element와 같은 모양) */
export interface DrawerKeyTarget {
  tagName?: string | null;
  isContentEditable?: boolean | null;
  getAttribute?: ((name: string) => string | null) | null;
}

const TYPING_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT", "OPTION"]);

/**
 * 화살표 키를 이전/다음 이동으로 해석한다.
 * - 입력 중인 칸(input·textarea·select·contenteditable)에서는 이동하지 않는다
 *   (검색어·메모를 고칠 때 커서가 움직여야 한다).
 * - 입력 칸 안에서도 이전/다음 버튼을 직접 누르는 것은 언제나 된다.
 */
export function drawerArrowStepOf(
  key: string,
  target: DrawerKeyTarget | null | undefined,
): "prev" | "next" | null {
  if (key !== "ArrowLeft" && key !== "ArrowRight") return null;
  const tag = (target?.tagName ?? "").toUpperCase();
  if (TYPING_TAGS.has(tag)) return null;
  if (target?.isContentEditable) return null;
  if (typeof target?.getAttribute === "function") {
    const role = target.getAttribute("role");
    if (role === "textbox" || role === "combobox" || role === "spinbutton") return null;
  }
  return key === "ArrowLeft" ? "prev" : "next";
}
