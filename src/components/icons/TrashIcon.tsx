import type { SVGProps } from 'react';

export default function TrashIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      {/* 桶身 */}
      <path d="M4 6 L16 6 L15 16 Q15 17 14 17 L6 17 Q5 17 5 16 Z" strokeWidth="1.6" />
      {/* 桶盖 */}
      <path d="M3 6 L17 6" strokeWidth="1.6" />
      <path d="M7 6 L7 4 Q7 3 8 3 L12 3 Q13 3 13 4 L13 6" strokeWidth="1.6" />
      {/* 桶身竖纹 */}
      <line x1="7.5" y1="8" x2="7.5" y2="15" strokeWidth="1.2" />
      <line x1="10" y1="8" x2="10" y2="15" strokeWidth="1.2" />
      <line x1="12.5" y1="8" x2="12.5" y2="15" strokeWidth="1.2" />
    </svg>
  );
}
