import { describe, expect, it } from "vitest";
import { parseCoord2RegionCode, resolveRegionFromCoords } from "../adapters/kakao-region";

const sample = JSON.stringify({
  meta: { total_count: 2 },
  documents: [
    {
      region_type: "H",
      code: "4377051000",
      address_name: "충청북도 음성군 음성읍 읍내리",
      region_1depth_name: "충청북도",
      region_2depth_name: "음성군",
      region_3depth_name: "음성읍",
      region_4depth_name: "읍내리",
    },
    {
      region_type: "B",
      code: "4377025021",
      address_name: "충청북도 음성군 음성읍 읍내리",
      region_1depth_name: "충청북도",
      region_2depth_name: "음성군",
      region_3depth_name: "음성읍",
      region_4depth_name: "읍내리",
    },
  ],
});

describe("카카오 좌표 → 시군구 판별", () => {
  it("법정동(B) 문서를 골라 시군구 5자리 코드로 줄인다", () => {
    const region = parseCoord2RegionCode(sample);
    expect(region).not.toBeNull();
    expect(region?.code).toBe("43770");
    expect(region?.name).toBe("음성군");
    expect(region?.sido).toBe("충청북도");
    expect(region?.regionType).toBe("B");
    expect(region?.regionCode).toBe("4377025021");
    expect(region?.dongName).toBe("음성읍");
  });

  it("법정동 문서가 없으면 행정동 문서로 대체한다", () => {
    const payload = JSON.stringify({
      documents: [
        {
          region_type: "H",
          code: "4311153000",
          region_1depth_name: "충청북도",
          region_2depth_name: "청주시 상당구",
          region_3depth_name: "중앙동",
        },
      ],
    });
    const region = parseCoord2RegionCode(payload);
    expect(region?.code).toBe("43111");
    expect(region?.name).toBe("청주시 상당구");
    expect(region?.regionType).toBe("H");
  });

  it("시군구 표에 없는 코드는 카카오 지역명을 그대로 쓴다", () => {
    const payload = JSON.stringify({
      documents: [
        { region_type: "B", code: "9999900000", region_1depth_name: "어딘가", region_2depth_name: "모르는군" },
      ],
    });
    const region = parseCoord2RegionCode(payload);
    expect(region?.code).toBe("99999");
    expect(region?.name).toBe("모르는군");
    expect(region?.sido).toBe("어딘가");
  });

  it("빈 응답·깨진 응답은 null", () => {
    expect(parseCoord2RegionCode("not json")).toBeNull();
    expect(parseCoord2RegionCode("{}")).toBeNull();
    expect(parseCoord2RegionCode(JSON.stringify({ documents: [] }))).toBeNull();
  });

  it("키가 없으면 호출하지 않고 사유를 돌려준다", async () => {
    const result = await resolveRegionFromCoords(36.939, 127.69, "");
    expect(result.ok).toBe(false);
    expect(result.reason).toBe("no_key");
  });

  it("좌표가 숫자가 아니면 bad_coords", async () => {
    const result = await resolveRegionFromCoords(Number.NaN, 127.69, "key");
    expect(result.ok).toBe(false);
    expect(result.reason).toBe("bad_coords");
  });
});
