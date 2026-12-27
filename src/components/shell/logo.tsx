/**
 * App mark without its tile: two shifted halves with a text cursor as the gap between them.
 */

import { useId } from "react"

export function Logo({ className }: { className?: string }) {
  const gradient = useId()
  return (
    <svg viewBox="80 76 352 360" aria-hidden="true" className={className}>
      <defs>
        <linearGradient id={gradient} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#5eead4" />
          <stop offset="1" stopColor="#3b82f6" />
        </linearGradient>
      </defs>
      <g strokeWidth="24" strokeLinejoin="round">
        <path
          d="M227 102v244a122 122 0 0 1 0-244z"
          fill="currentColor"
          stroke="currentColor"
        />
        <path
          d="M285 166v244a122 122 0 0 0 0-244z"
          fill={`url(#${gradient})`}
          stroke={`url(#${gradient})`}
        />
      </g>
    </svg>
  )
}
