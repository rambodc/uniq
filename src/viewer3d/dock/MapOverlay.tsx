import { useMemo, useState } from "react";
import { ChevronRight, ChevronUp, Globe, List, MapPin, Search } from "lucide-react";
import { BrandLoader } from "../../core/loaders";
import type { DockContext } from "./types";

export function MapOverlay({ ctx }: { ctx: DockContext }) {
  const { mapState, isMobile } = ctx;
  const { wells, loading, usingFallback, selected, mode, satelliteOn, toggleSatellite, pickWell, showMap } = mapState;
  const [query, setQuery] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return wells;
    return wells.filter((w) =>
      (w.name + " " + w.uwi + " " + w.field + " " + w.province).toLowerCase().includes(q)
    );
  }, [wells, query]);

  // State 1: 2D Well Picker over Alberta satellite map
  if (mode !== "landed") {
    return (
      <section className={isMobile ? "v3d-wells-card is-mobile" : "v3d-wells-card"} aria-label="Alberta Wells picker">
        <header className="v3d-wells-head">
          <div className="v3d-wells-title">
            <span className="v3d-wells-badge"><MapPin size={15} aria-hidden="true" /></span>
            <h2>Alberta Wells</h2>
          </div>
          <span className="v3d-wells-count">{wells.length} wells</span>
        </header>

        <label className="v3d-c2-search">
          <Search size={14} aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search well name or UWI"
            aria-label="Search Alberta wells"
          />
        </label>

        {loading ? (
          <div className="v3d-mapload"><BrandLoader label="Loading Uniq Wells…" small /></div>
        ) : filtered.length === 0 ? (
          <p className="v3d-wells-empty">No wells match &ldquo;{query}&rdquo;.</p>
        ) : (
          <div className="v3d-wells-list">
            {filtered.map((w) => {
              const isOn = selected?.id === w.id;
              return (
                <button
                  key={w.id}
                  type="button"
                  className={isOn ? "v3d-well-row is-on" : "v3d-well-row"}
                  onClick={() => pickWell(w)}
                >
                  <span className="v3d-well-pin"><MapPin size={14} aria-hidden="true" /></span>
                  <span className="v3d-well-txt">
                    <b>{w.name}</b>
                    <small>
                      {w.uwi || w.field || w.province}
                      {w.dateLabel ? " · " + w.dateLabel : ""}
                    </small>
                  </span>
                  <ChevronRight size={15} className="v3d-well-chev" aria-hidden="true" />
                </button>
              );
            })}
          </div>
        )}

        <p className="v3d-wells-foot">
          <MapPin size={12} aria-hidden="true" />
          <span>{usingFallback ? "Preview pads — tap a well to fly the rig onto its satellite pad" : "Tap a well to fly the rig onto its satellite pad"}</span>
        </p>
      </section>
    );
  }

  // State 2: Landed on Satellite Ground — Mobile
  if (isMobile) {
    return (
      <>
        <div className="v3d-m-map-top">
          <div className="v3d-m-map-searchwrap">
            <label className="v3d-c2-search is-glass">
              <Search size={14} aria-hidden="true" />
              <input
                type="search"
                value={query}
                onFocus={() => setSearchFocused(true)}
                onBlur={() => setTimeout(() => setSearchFocused(false), 180)}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search Alberta well or UWI"
                aria-label="Search Alberta well or UWI"
              />
            </label>
            {searchFocused && filtered.length > 0 && (
              <div className="v3d-search-pop is-down">
                {filtered.slice(0, 5).map((w) => (
                  <button
                    key={w.id}
                    type="button"
                    className="v3d-search-hit"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      setQuery("");
                      setSearchFocused(false);
                      pickWell(w);
                    }}
                  >
                    <MapPin size={13} aria-hidden="true" />
                    <span><b>{w.name}</b><small>{w.uwi || w.field}</small></span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="v3d-m-map-row">
            {selected && (
              <div className="v3d-well-pill">
                <span className="v3d-well-pill-ico"><MapPin size={13} aria-hidden="true" /></span>
                <span className="v3d-well-pill-txt">
                  <b>{selected.name}</b>
                  {selected.uwi && <small>{selected.uwi}</small>}
                </span>
              </div>
            )}
            <button
              type="button"
              className={satelliteOn ? "v3d-toggle-pill is-on" : "v3d-toggle-pill"}
              role="switch"
              aria-checked={satelliteOn}
              onClick={toggleSatellite}
            >
              <Globe size={14} aria-hidden="true" />
              <span>Satellite</span>
              <span className="v3d-switch" aria-hidden="true"><i /></span>
            </button>
          </div>
        </div>

        <button type="button" className="v3d-m-picker-pill" onClick={showMap}>
          <List size={14} aria-hidden="true" />
          <span>2D Well Picker</span>
          <ChevronUp size={14} aria-hidden="true" />
        </button>
      </>
    );
  }

  // State 2: Landed on Satellite Ground — Desktop
  return (
    <section className="v3d-map-bar" aria-label="Satellite well controls">
      <div className="v3d-map-searchwrap">
        <label className="v3d-c2-search is-inline">
          <Search size={14} aria-hidden="true" />
          <input
            type="search"
            value={query}
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setTimeout(() => setSearchFocused(false), 180)}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search another well…"
            aria-label="Search another well"
          />
        </label>
        {searchFocused && filtered.length > 0 && (
          <div className="v3d-search-pop is-up">
            {filtered.slice(0, 6).map((w) => (
              <button
                key={w.id}
                type="button"
                className="v3d-search-hit"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setQuery("");
                  setSearchFocused(false);
                  pickWell(w);
                }}
              >
                <MapPin size={13} aria-hidden="true" />
                <span><b>{w.name}</b><small>{w.uwi || w.field}</small></span>
              </button>
            ))}
          </div>
        )}
      </div>

      {selected && (
        <div className="v3d-well-pill">
          <span className="v3d-well-pill-ico"><MapPin size={14} aria-hidden="true" /></span>
          <span className="v3d-well-pill-txt">
            <b>{selected.name}</b>
            {selected.uwi && <small>{selected.uwi}</small>}
          </span>
        </div>
      )}

      <button
        type="button"
        className={satelliteOn ? "v3d-sat-toggle is-on" : "v3d-sat-toggle"}
        role="switch"
        aria-checked={satelliteOn}
        onClick={toggleSatellite}
      >
        <Globe size={14} aria-hidden="true" />
        <span>Satellite Ground</span>
        <span className="v3d-switch" aria-hidden="true"><i /></span>
      </button>

      <button type="button" className="v3d-picker-btn" onClick={showMap}>
        <List size={14} aria-hidden="true" />
        <span>2D Well Picker</span>
      </button>
    </section>
  );
}
