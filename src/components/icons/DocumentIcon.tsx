import type { SVGProps } from 'react';

export default function DocumentIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 18 18"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      {/* 纸张轮廓 */}
      <path
        d="M3 1 L11 1 L15 5 L15 16 Q15 17 14 17 L4 17 Q3 17 3 16 L3 2 Q3 1 4 1"
        strokeWidth="1.5"
      />
      {/* 折角 */}
      <path d="M11 1 L11 5 L15 5" strokeWidth="1.5" />
      {/* 内容横线 */}
      <line x1="5" y1="8" x2="13" y2="8" strokeWidth="1.2" />
      <line x1="5" y1="11" x2="12" y2="11" strokeWidth="1.2" />
      <line x1="5" y1="14" x2="10" y2="14" strokeWidth="1.2" />
    </svg>
  );
}
