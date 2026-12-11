/** The default picture for someone without a photo: a neutral person silhouette (top bar, Profile, User Access). */
export default function Silhouette({ size }: { size: number }) {
  return <svg className="portal-silhouette" viewBox="0 0 64 64" width={size} height={size} aria-hidden="true" focusable="false">
    <rect width="64" height="64" fill="var(--portal-silhouette-bg, #c9d3dc)" />
    <circle cx="32" cy="25" r="11.5" fill="var(--portal-silhouette-fg, #f4f7fa)" />
    <path d="M10 64c0-13.3 9.9-22 22-22s22 8.7 22 22z" fill="var(--portal-silhouette-fg, #f4f7fa)" />
  </svg>;
}
