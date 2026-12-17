import { useMemo, useState } from "react";
import { Compass, Map as MapIcon, MapPin, RotateCcw, Search } from "lucide-react";
import { BrandLoader } from "../../core/loaders";
import { Chip } from "./ui";
import type { TabContext } from "./types";

export default function MapTab({ mapState }: TabContext) {
  const [query, setQuery] = useState("");
  const { wells, loading, usingFallback, selected, mode, pickWell, showMap, clearPad } = mapState;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? wells.filter((w) => w.name.toLowerCase().includes(q) || w.uwi.toLowerCase().includes(q) || w.field.toLowerCase().includes(q) || w.operator.toLowerCase().includes(q))
      : wells;
    return list.slice(0, 60);
  }, [wells, query]);

  return <>
    {selected && (
      <div className="v3d-group">
        <h3>Selected pad</h3>
        <div className="v3d-wellcard">
          <b>{selected.name}</b>
          {selected.uwi && <span className="v3d-wellmeta">{selected.uwi}</span>}
          <span className="v3d-wellmeta">
            {selected.lat.toFixed(4)}° N, {Math.abs(selected.lon).toFixed(4)}° W
            {selected.dateLabel ? " · " + selected.dateLabel : ""}
          </span>
          <div className="v3d-chips">
            {mode !== "map" && <Chip onClick={showMap}><MapIcon size={14} aria-hidden="true" />Pick another well</Chip>}
            {mode === "landed" && <Chip onClick={clearPad}><RotateCcw size={14} aria-hidden="true" />Standard lease</Chip>}
          </div>
        </div>
      </div>
    )}
    <div className="v3d-group">
      <h3>Uniq Wells <b>{wells.length}</b></h3>
      <label className="v3d-search">
        <Search size={14} aria-hidden="true" />
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search well name, UWI, field…" aria-label="Search Uniq Wells" />
      </label>
      {usingFallback && <p className="v3d-hint">Preview mode: showing Alberta sample well pads.</p>}
      {loading ? (
        <div className="v3d-mapload"><BrandLoader label="Loading Uniq Wells…" small /></div>
      ) : filtered.length === 0 ? (
        <p className="v3d-hint">No Uniq Wells match &ldquo;{query}&rdquo;.</p>
      ) : (
        <div className="v3d-welllist">
          {filtered.map((w) => (
            <button
              key={w.id}
              type="button"
              className={selected?.id === w.id ? "v3d-wellitem is-on" : "v3d-wellitem"}
              onClick={() => pickWell(w)}
            >
              <MapPin size={14} aria-hidden="true" />
              <span>
                <b>{w.name}</b>
                <small>
                  {w.uwi || w.field || w.province}
                  {w.dateLabel ? " · " + w.dateLabel : ""}
                </small>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
    <p className="v3d-hint"><Compass size={14} aria-hidden="true" /><span>Pick any Uniq Well to fly down onto its satellite pad and place the 3D rig oriented to true north.</span></p>
  </>;
}
