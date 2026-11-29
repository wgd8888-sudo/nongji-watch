import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  // 테스트 러너가 내부 서버 주소를 해석할 때 localhost DNS에 의존하지 않도록 고정한다.
  server: { host: "127.0.0.1" },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    reporters: ["default"],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
