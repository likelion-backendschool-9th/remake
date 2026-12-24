type ChevronLeftIconProps = {
  className?: string;
};

/**
 * 피그마 "서브 헤더/chevron-left"(lucide chevron-left). 32로 그리면 화살표 8×16, 선 2가 된다.
 * 아이콘은 Solar만 쓰는 게 규칙이지만(frontend/AGENTS.md), 피그마 앱바와 모양을 맞추려고 사용자 요청(2026-12-24)으로
 * 뒤로 가기만 lucide 모양을 쓴다. 라이브러리는 들이지 않고 lucide 원본 path만 옮겼다.
 */
export function ChevronLeftIcon({ className }: ChevronLeftIconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d="m15 18-6-6 6-6" />
    </svg>
  );
}
