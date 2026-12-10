import { Component, type ErrorInfo, type ReactNode } from "react";

/** Catches a page that fails to load (for example a code chunk that a new deploy removed) and shows an inline message with a
 *  Reload button, in the site's own style, instead of a blank screen. Not a modal. */
export default class RouteErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: unknown, info: ErrorInfo) { console.warn("A page failed to load", error, info.componentStack); }
  render() {
    if (!this.state.failed) return this.props.children;
    return <main className="portal-center" role="alert"><div style={{ textAlign: "center", maxWidth: 380 }}>
      <p style={{ margin: "0 0 18px", fontSize: 16, lineHeight: 1.5 }}>This page could not be loaded. It may have been updated. Reload to get the latest version.</p>
      <button type="button" className="button-primary" onClick={() => window.location.reload()}>Reload</button>
    </div></main>;
  }
}
