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
        d="M3 2 L10 2 L14 6 L14 15 Q14 16 13 16 L5 16 Q4 16 4 15 L4 3 Q4 2 5 2"
        strokeWidth="1.5"
      />
      {/* 折角 */}
      <path d="M10 2 L10 6 L14 6" strokeWidth="1.5" />
      {/* 内容横线 */}
      <line x1="5" y1="8" x2="13" y2="8" strokeWidth="1.2" />
      <line x1="5" y1="11" x2="12" y2="11" strokeWidth="1.2" />
      <line x1="5" y1="14" x2="10" y2="14" strokeWidth="1.2" />
    </svg>
  );
}
