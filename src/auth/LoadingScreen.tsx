import { useEffect, useState } from "react";
import { BrandLoader } from "../core/loaders";

/** Shown while Firebase Auth or the access record is still loading. */
export default function LoadingScreen() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), 8_000);
    return () => window.clearTimeout(timer);
  }, []);
  return <main className="portal-center ld-center"><div>
    <BrandLoader page label="Opening your UniqEnergy workspace…" />
    {slow && <div className="ld-slow"><p>This is taking longer than usual. Check your connection and try again.</p><button type="button" className="button-primary" onClick={() => window.location.reload()}>Retry</button></div>}
  </div></main>;
}
