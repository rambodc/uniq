import WellboreBody, { DrillingCard, TopRow, WellStory } from "../overview/Overview";
import { DetailWaiting } from "./shared";
import type { Section, SectionCtx } from "./types";

/** Well Info: the well itself. Story, drilling company, key facts and map, the 3D wellbore with hole sections, and the Hole sections & casing beside it. */
function InfoView({ id, row, well, model, request }: SectionCtx) {
  return <>
    {well && <WellStory model={model} />}
    {well && <DrillingCard well={well} model={model} />}
    <TopRow id={id} row={row} well={well} model={model} />
    {well ? <WellboreBody id={id} model={model} /> : <DetailWaiting well={well} request={request} />}
  </>;
}

const info: Section = { key: "info", label: "Well Info", render: (c) => <InfoView {...c} /> };
export default info;
