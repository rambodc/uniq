import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import WellView from "../../wells/WellView";
import { BASE } from "../ui";
import "../../wells/wells.css";
import "../../wells/home/wellsHome.css";
import "../../wells/plannerReadOnly.css";
import "./home.css";

/** Phone Well Planner, for people without Wells access: the real Wells well page, read-only, full screen inside Well Planner.
 *  Close returns to the Well Planner home exactly as it was (the home URL travels in ?back=). */
export default function PlannerWellPage() {
  const { wellId = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const id = decodeURIComponent(wellId);
  const back = params.get("back") || "";
  const goBack = () => navigate(back.startsWith(BASE) ? back : BASE, { replace: true });
  const plannerHref = (other: string) => BASE + "/well/" + encodeURIComponent(other) + (back ? "?back=" + encodeURIComponent(back) : "");
  return <div className="wh wph wph-wellpage">
    <WellView key={id} panel={{ id, tab: params.get("pt") || "info", readOnly: true, plannerHref,
      onTab: (t) => { const next = new URLSearchParams(params); next.set("pt", t); setParams(next, { replace: true }); },
      onFull: () => {}, onClose: goBack }} />
  </div>;
}
