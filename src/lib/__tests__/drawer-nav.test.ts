import { describe, expect, it } from "vitest";
import {
  drawerArrowStepOf,
  drawerPositionLabelOf,
  drawerPositionOf,
  drawerStepIdOf,
} from "../drawer-nav";

const list = [{ id: "a" }, { id: "b" }, { id: "c" }];

describe("드로어 이전/다음 위치", () => {
  it("목록 가운데 후보는 앞뒤 ID와 위치(N / M)를 준다", () => {
    const position = drawerPositionOf(list, "b");
    expect(position).not.toBeNull();
    expect(position?.index).toBe(2);
    expect(position?.total).toBe(3);
    expect(position?.prevId).toBe("a");
    expect(position?.nextId).toBe("c");
    expect(position?.hasPrev).toBe(true);
    expect(position?.hasNext).toBe(true);
    expect(position?.label).toBe("2 / 3");
  });

  it("첫 후보는 이전이 없고 마지막 후보는 다음이 없다", () => {
    const first = drawerPositionOf(list, "a");
    expect(first?.hasPrev).toBe(false);
    expect(first?.prevId).toBeNull();
    expect(first?.nextId).toBe("b");
    expect(first?.label).toBe("1 / 3");

    const last = drawerPositionOf(list, "c");
    expect(last?.hasNext).toBe(false);
    expect(last?.nextId).toBeNull();
    expect(last?.prevId).toBe("b");
    expect(last?.label).toBe("3 / 3");
  });

  it("목록에 없거나 후보가 없으면 이동 정보를 만들지 않는다", () => {
    expect(drawerPositionOf(list, "없는후보")).toBeNull();
    expect(drawerPositionOf(list, null)).toBeNull();
    expect(drawerPositionOf(list, "")).toBeNull();
    expect(drawerPositionOf([], "a")).toBeNull();
  });

  it("한 건뿐인 목록은 1 / 1에 이전·다음이 모두 없다", () => {
    const only = drawerPositionOf([{ id: "only" }], "only");
    expect(only?.label).toBe("1 / 1");
    expect(only?.hasPrev).toBe(false);
    expect(only?.hasNext).toBe(false);
  });

  it("이전/다음으로 넘어갈 ID를 구한다(끝에서는 null)", () => {
    expect(drawerStepIdOf(list, "b", "prev")).toBe("a");
    expect(drawerStepIdOf(list, "b", "next")).toBe("c");
    expect(drawerStepIdOf(list, "a", "prev")).toBeNull();
    expect(drawerStepIdOf(list, "c", "next")).toBeNull();
    expect(drawerStepIdOf(list, "없는후보", "next")).toBeNull();
  });

  it("위치 표기는 잘못된 값도 안전하게 다룬다", () => {
    expect(drawerPositionLabelOf(3, 73)).toBe("3 / 73");
    expect(drawerPositionLabelOf(1, 0)).toBe("- / 0");
    expect(drawerPositionLabelOf(0, 5)).toBe("1 / 5");
    expect(drawerPositionLabelOf(9, 5)).toBe("5 / 5");
    expect(drawerPositionLabelOf(Number.NaN, 5)).toBe("1 / 5");
  });
});

describe("드로어 화살표 키", () => {
  it("←/→ 는 이전/다음 이동으로 해석한다", () => {
    expect(drawerArrowStepOf("ArrowLeft", { tagName: "DIV" })).toBe("prev");
    expect(drawerArrowStepOf("ArrowRight", { tagName: "DIV" })).toBe("next");
    expect(drawerArrowStepOf("Escape", { tagName: "DIV" })).toBeNull();
    expect(drawerArrowStepOf("a", null)).toBeNull();
  });

  it("입력 중인 칸에서는 이동하지 않는다", () => {
    expect(drawerArrowStepOf("ArrowLeft", { tagName: "INPUT" })).toBeNull();
    expect(drawerArrowStepOf("ArrowRight", { tagName: "TEXTAREA" })).toBeNull();
    expect(drawerArrowStepOf("ArrowRight", { tagName: "SELECT" })).toBeNull();
    expect(drawerArrowStepOf("ArrowRight", { tagName: "DIV", isContentEditable: true })).toBeNull();
    expect(drawerArrowStepOf("ArrowRight", null)).toBe("next");
  });

  it("role=textbox 같은 입력 역할에서는 이동하지 않는다", () => {
    const textbox = { tagName: "DIV", getAttribute: (name: string) => (name === "role" ? "textbox" : null) };
    expect(drawerArrowStepOf("ArrowLeft", textbox)).toBeNull();
    const plain = { tagName: "DIV", getAttribute: () => null };
    expect(drawerArrowStepOf("ArrowLeft", plain)).toBe("prev");
  });
});
