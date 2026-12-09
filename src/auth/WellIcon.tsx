import { useId } from "react";
import type { LucideProps } from "lucide-react";

/** Wells icon (option B): a derrick above ground and a wellbore turning horizontal into the target zone.
 *  Full colour, same look in light and dark themes; drop-in for a lucide icon (takes size, className, aria-*). */
function WellIcon(props: LucideProps) {
  const { size = 24, className, ...rest } = props;
  delete rest.strokeWidth; delete rest.color; delete rest.absoluteStrokeWidth;
  const id = useId().replace(/:/g, "");
  return <svg viewBox="0 0 64 64" width={size} height={size} className={className ? `well-icon ${className}` : "well-icon"} xmlns="http://www.w3.org/2000/svg" {...rest}>
    <defs>
      <linearGradient id={`${id}e`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#7c5cff" /><stop offset="1" stopColor="#2c1d63" /></linearGradient>
      <linearGradient id={`${id}b`} x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#5ef2d0" /><stop offset="1" stopColor="#1ce7be" /></linearGradient>
    </defs>
    <rect x="3" y="37" width="58" height="24" rx="6" fill={`url(#${id}e)`} />
    <rect x="3" y="50" width="58" height="6" fill="#1ce7be" opacity=".25" />
    <path d="M3 43.5h58" stroke="#a78bfa" strokeWidth="1.3" opacity=".7" />
    <path d="M19 37 32 3 45 37" fill="none" stroke="#f5b942" strokeWidth="3.8" strokeLinejoin="round" strokeLinecap="round" />
    <path d="M24 24h16M22 31l17-11M42 31 25 20M27 14h10" stroke="#f5b942" strokeWidth="2.1" strokeLinecap="round" />
    <rect x="28" y="1.5" width="8" height="4" rx="1.2" fill="#ff8a3d" />
    <rect x="14" y="35" width="36" height="4" rx="1.6" fill="#5cb3ff" />
    <path d="M32 39v6c0 6 3 8 9 8h13" fill="none" stroke={`url(#${id}b)`} strokeWidth="4.4" strokeLinecap="round" />
    <circle cx="55" cy="53" r="3.6" fill="#ff6a3d" />
  </svg>;
}
/** Tells AppIcon to put this full-colour glyph on a dark chip instead of the accent gradient. */
WellIcon.colorful = true;
export default WellIcon;
