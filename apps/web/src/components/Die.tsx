export function Die({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect
        x="2"
        y="2"
        width="28"
        height="28"
        rx="7"
        fill="#FFF7E6"
        stroke="#2A1E13"
        strokeWidth="2.5"
      />
      <circle cx="10" cy="10" r="2.6" fill="#CF4338" />
      <circle cx="16" cy="16" r="2.6" fill="#CF4338" />
      <circle cx="22" cy="22" r="2.6" fill="#CF4338" />
      <circle cx="22" cy="10" r="2.6" fill="#2A1E13" />
      <circle cx="10" cy="22" r="2.6" fill="#2A1E13" />
    </svg>
  );
}
