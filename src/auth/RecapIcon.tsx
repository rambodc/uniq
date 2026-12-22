import type { LucideProps } from "lucide-react";

/** Document + sparkle icon for the Recap mini app. */
export default function RecapIcon({ size = 24, strokeWidth = 2, ...props }: LucideProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" />
      <path d="M14 2v5a2 2 0 0 0 2 2h4" />
      <path d="M8 13h4" />
      <path d="M8 17h6" />
      <path d="M18.5 2.5l.65 1.85L21 5l-1.85.65-.65 1.85-.65-1.85L16 5l1.85-.65.65-1.85z" fill="currentColor" stroke="none" />
    </svg>
  );
}
