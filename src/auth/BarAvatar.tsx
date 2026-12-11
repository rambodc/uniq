import { Link } from "react-router-dom";
import { useAuth } from "./AuthContext";
import Silhouette from "./Silhouette";

/** Top-bar profile button: the user's round photo (or the person silhouette) linking to the Profile page, where settings live. */
export default function BarAvatar() {
  const { profile, can } = useAuth();
  if (!profile) return null;
  const inner = profile.photo
    ? <img className="portal-bar-avatar-img" src={profile.photo} alt="" width={38} height={38} />
    : <Silhouette size={38} />;
  const label = "Profile and settings";
  if (!can("profile")) return <span className="portal-bar-avatar" aria-hidden="true">{inner}</span>;
  return <Link to="/profile" className="portal-bar-avatar" aria-label={label} title={label}>{inner}</Link>;
}
