import type { SVGProps } from 'react';

export default function KnowledgeBaseIcon(props: SVGProps<SVGSVGElement>) {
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
      {/* 左侧竹简 */}
      <rect x="3" y="3" width="4" height="14" rx="1" strokeWidth="1.6" />
      {/* 中间竹简（略高） */}
      <rect x="8" y="2" width="4" height="16" rx="1" strokeWidth="1.6" />
      {/* 右侧竹简 */}
      <rect x="13" y="3" width="4" height="14" rx="1" strokeWidth="1.6" />
      {/* 上绳编 */}
      <line x1="2" y1="7" x2="18" y2="7" strokeWidth="1.4" />
      <line x1="7" y1="6" x2="7" y2="8" strokeWidth="1.2" />
      <line x1="12" y1="6" x2="12" y2="8" strokeWidth="1.2" />
      {/* 下绳编 */}
      <line x1="2" y1="13" x2="18" y2="13" strokeWidth="1.4" />
      <line x1="7" y1="12" x2="7" y2="14" strokeWidth="1.2" />
      <line x1="12" y1="12" x2="12" y2="14" strokeWidth="1.2" />
    </svg>
  );
}
