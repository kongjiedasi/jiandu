import type { SVGProps } from 'react';

export default function NiaoqueLogoIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 28 28"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      {/* 圆形底 */}
      <circle cx="14" cy="14" r="11" strokeWidth="1.8" />
      {/* 眼睛 */}
      <circle cx="11" cy="12.5" r="1.3" fill="currentColor" />
      {/* 喙 */}
      <path d="M8 14 L5 12.5 L8 16" strokeWidth="1.6" />
      {/* 背部/翅膀 */}
      <path d="M16 11 Q21 11 22 15 Q23 18 19 20" strokeWidth="1.8" />
      {/* 腹部 */}
      <path d="M14 17 Q15 21 19 20" strokeWidth="1.8" />
      {/* 翅膀线条 */}
      <path d="M16 15.5 Q19 14 20 17" strokeWidth="1.6" />
    </svg>
  );
}
