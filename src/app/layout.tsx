import type { Metadata } from "next";
import { Analytics } from "@vercel/analytics/next";
import "./globals.css";
import { SiteHeader } from "@/components/SiteHeader";

export const metadata: Metadata = {
  title: "농지워치 — 농지법 위반 포상 후보 선별",
  description:
    "소규모 근린생활시설과 인접 농지를 교차 분석해 농지법 위반 신고 포상 후보를 선별하는 대시보드",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko">
      <body className="min-h-screen antialiased">
        <SiteHeader />
        <main className="mx-auto w-full max-w-[1680px] px-5 pb-24 pt-8 lg:px-8">{children}</main>
        <footer className="border-t border-line-soft px-5 py-8 text-center text-xs text-ink-faint">
          농지워치 · 공개 데이터 교차 분석 결과는 위반 여부를 확정하지 않습니다. 신고 전 관할 행정청 확인이 필요합니다.
        </footer>
        {/* Vercel Web Analytics: 쿠키 없이 방문자·페이지뷰만 집계한다(Hobby 무료). */}
        <Analytics />
      </body>
    </html>
  );
}
