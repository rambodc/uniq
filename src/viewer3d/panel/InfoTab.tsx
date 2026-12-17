import type { TabContext } from "./types";

export default function InfoTab({ model }: TabContext) {
  return <>
    <dl className="v3d-info">{model.info.map((i) => <div key={i.label}><dt>{i.label}</dt><dd>{i.value}</dd></div>)}</dl>
    <div className="v3d-legend"><p><i className="is-down" />Mud going down</p><p><i className="is-up" />Returns up the annulus</p></div>
  </>;
}
