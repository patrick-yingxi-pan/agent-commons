/** Agent Commons geometric brand emblem — connected nodes around a shared center. */
export function ClaudeMark({ size = 22 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="text-accent"
    >
      <path
        d="M12 4.25L18.75 12L12 19.75L5.25 12L12 4.25Z"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      <path
        d="M12 4.25V19.75M5.25 12H18.75"
        stroke="currentColor"
        strokeWidth="1.25"
        strokeOpacity="0.45"
      />
      <circle cx="12" cy="12" r="2.75" fill="currentColor" />
      <circle cx="12" cy="4.25" r="1.5" fill="currentColor" />
      <circle cx="18.75" cy="12" r="1.5" fill="currentColor" />
      <circle cx="12" cy="19.75" r="1.5" fill="currentColor" />
      <circle cx="5.25" cy="12" r="1.5" fill="currentColor" />
    </svg>
  )
}
