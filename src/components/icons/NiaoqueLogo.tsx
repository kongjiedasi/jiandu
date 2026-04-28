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
        {/* 左侧竹简 */}
        <rect x="2" y="6" width="6" height="20" rx="1.2" strokeWidth="2" />
        {/* 左中竹简 */}
        <rect x="9" y="4" width="6" height="24" rx="1.2" strokeWidth="2" />
        {/* 右中竹简 */}
        <rect x="16" y="4" width="6" height="24" rx="1.2" strokeWidth="2" />
        {/* 右侧竹简 */}
        <rect x="23" y="6" width="5" height="20" rx="1" strokeWidth="2" />
        {/* 上绳编 */}
        <line x1="1" y1="11" x2="29" y2="11" strokeWidth="1.6" />
        <line x1="8" y1="10" x2="8" y2="12" strokeWidth="1.4" />
        <line x1="15" y1="10" x2="15" y2="12" strokeWidth="1.4" />
        <line x1="22" y1="10" x2="22" y2="12" strokeWidth="1.4" />
        {/* 下绳编 */}
        <line x1="1" y1="21" x2="29" y2="21" strokeWidth="1.6" />
        <line x1="8" y1="20" x2="8" y2="22" strokeWidth="1.4" />
        <line x1="15" y1="20" x2="15" y2="22" strokeWidth="1.4" />
        <line x1="22" y1="20" x2="22" y2="22" strokeWidth="1.4" />
        {/* 中间文字暗示 */}
        <line x1="12" y1="14" x2="20" y2="14" strokeWidth="1.4" />
        <line x1="12" y1="17" x2="18" y2="17" strokeWidth="1.4" />
      </g>
      {/* 文字 */}
      <text
        x="40"
        y="24"
        fill="currentColor"
        className={textClassName}
        style={{
          fontFamily: 'system-ui, -apple-system, sans-serif',
          fontSize: '17px',
          fontWeight: 600,
        }}
      >
        简牍
      </text>
    </svg>
  );
}
