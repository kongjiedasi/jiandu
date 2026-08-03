import type { SVGProps } from 'react';

export default function FolderIcon(props: SVGProps<SVGSVGElement>) {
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
      {/* 文件夹主体 */}
      <path
        d="M1.5 5 L1.5 16 Q1.5 16.5 2 16.5 L18 16.5 Q18.5 16.5 18.5 16 L18.5 7 Q18.5 6.5 18 6.5 L9 6.5 L8 5 Q7.5 4.5 7 4.5 L2 4.5 Q1.5 4.5 1.5 5 Z"
        strokeWidth="1.4"
      />
      {/* 标签凸起 */}
      <path d="M1.5 5 L8 5" strokeWidth="1.4" />
    </svg>
  );
}
