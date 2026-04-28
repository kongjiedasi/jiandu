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
      {/* 左侧竹简 */}
      <rect x="4" y="5" width="5" height="18" rx="1.2" strokeWidth="1.8" />
      {/* 左中竹简 */}
      <rect x="10" y="3" width="5" height="22" rx="1.2" strokeWidth="1.8" />
      {/* 右中竹简 */}
      <rect x="16" y="3" width="5" height="22" rx="1.2" strokeWidth="1.8" />
      {/* 右侧竹简 */}
      <rect x="22" y="5" width="4" height="18" rx="1" strokeWidth="1.8" />
      {/* 上绳编 */}
      <line x1="3" y1="10" x2="25" y2="10" strokeWidth="1.4" />
      <line x1="9" y1="9" x2="9" y2="11" strokeWidth="1.2" />
      <line x1="15" y1="9" x2="15" y2="11" strokeWidth="1.2" />
      <line x1="21" y1="9" x2="21" y2="11" strokeWidth="1.2" />
      {/* 下绳编 */}
      <line x1="3" y1="18" x2="25" y2="18" strokeWidth="1.4" />
      <line x1="9" y1="17" x2="9" y2="19" strokeWidth="1.2" />
      <line x1="15" y1="17" x2="15" y2="19" strokeWidth="1.2" />
      <line x1="21" y1="17" x2="21" y2="19" strokeWidth="1.2" />
      {/* 中间文字暗示 */}
      <line x1="12" y1="13" x2="19" y2="13" strokeWidth="1.2" />
      <line x1="12" y1="15" x2="17" y2="15" strokeWidth="1.2" />
    </svg>
  );
}
