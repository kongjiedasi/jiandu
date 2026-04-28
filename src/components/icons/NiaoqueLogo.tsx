import type { SVGProps } from 'react';

interface NiaoqueLogoProps extends SVGProps<SVGSVGElement> {
  textClassName?: string;
}

export default function NiaoqueLogo({ textClassName, ...props }: NiaoqueLogoProps) {
  return (
    <svg
      width="120"
      height="36"
      viewBox="0 0 120 36"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      <g transform="translate(0, 2)">
        {/* 圆形底 */}
        <circle cx="14" cy="16" r="12" strokeWidth="2" />
        {/* 眼睛 */}
        <circle cx="11" cy="14.5" r="1.5" fill="currentColor" />
        {/* 喙 */}
        <path d="M8 16 L4 14 L8 18.5" strokeWidth="1.8" />
        {/* 背部/翅膀 */}
        <path d="M17 12 Q23 12 24.5 17 Q25.5 21 20 24" strokeWidth="2" />
        {/* 腹部 */}
        <path d="M14 19 Q15.5 25 20 24" strokeWidth="2" />
        {/* 翅膀线条 */}
        <path d="M17 17.5 Q21 15 22.5 18.5" strokeWidth="1.8" />
      </g>
      {/* 文字 */}
      <text
        x="38"
        y="22"
        fill="currentColor"
        className={textClassName}
        style={{
          fontFamily: 'system-ui, -apple-system, sans-serif',
          fontSize: '17px',
          fontWeight: 600,
        }}
      >
        鸟雀
      </text>
    </svg>
  );
}
