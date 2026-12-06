interface QueueEmptyArtProps {
  className?: string;
}

/**
 * The drawing of an empty queue: three sheets waiting their turn, the front
 * one lifting off. Drawn with the text colour so it follows every appearance.
 */
export function QueueEmptyArt({ className }: QueueEmptyArtProps) {
  return (
    <svg
      viewBox="0 0 64 48"
      aria-hidden="true"
      focusable="false"
      className={className}
      fill="none"
    >
      <rect
        x="10"
        y="18"
        width="38"
        height="26"
        rx="5"
        stroke="currentColor"
        strokeOpacity="0.3"
        strokeWidth="1.5"
      />
      <rect
        x="16"
        y="11"
        width="38"
        height="26"
        rx="5"
        stroke="currentColor"
        strokeOpacity="0.55"
        strokeWidth="1.5"
      />
      <rect
        x="22"
        y="4"
        width="38"
        height="26"
        rx="5"
        fill="currentColor"
        fillOpacity="0.08"
        stroke="currentColor"
        strokeOpacity="0.9"
        strokeWidth="1.5"
      />
      <path
        d="M30 17h22M30 22h15"
        stroke="currentColor"
        strokeOpacity="0.7"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <path
        d="M48 33l4 4-4 4"
        stroke="currentColor"
        strokeOpacity="0.45"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
