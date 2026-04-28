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
      {/* 后面的书（直立） */}
      <rect x="2" y="1" width="9" height="15" rx="1.5" strokeWidth="1.6" />
      <line x1="5" y1="4" x2="10" y2="4" strokeWidth="1.2" />
      <line x1="5" y1="7" x2="10" y2="7" strokeWidth="1.2" />
      <line x1="5" y1="10" x2="8" y2="10" strokeWidth="1.2" />
      {/* 前面的书（倾斜 -6°） */}
      <rect
        x="6"
        y="3"
        width="8"
        height="12"
        rx="1.2"
        strokeWidth="1.6"
        transform="rotate(-6 10 9)"
      />
      <line x1="8" y1="6" x2="11.5" y2="6" strokeWidth="1.2" transform="rotate(-6 10 9)" />
      <line x1="8" y1="9" x2="11.5" y2="9" strokeWidth="1.2" transform="rotate(-6 10 9)" />
    </svg>
  );
}
