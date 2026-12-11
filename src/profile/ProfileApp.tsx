import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { EmailAuthProvider, reauthenticateWithCredential, updatePassword } from "firebase/auth";
import { Bell, Camera, ChevronDown, CircleUserRound, KeyRound, Laptop, LogOut, Monitor, Moon, Palette, ScanFace, ShieldCheck, Smartphone, Sun, SunMoon } from "lucide-react";
import { auth } from "../core/firebase";
import { getMyPhoto, getMySettings, messageOf, removeMyPhoto, setMyNotifications, setMyPhoto, type MySettings } from "../core/api";
import { useAuth } from "../auth/AuthContext";
import { useThemeChoice, type ThemeChoice } from "../auth/Theme";
import FaceIdPanel, { withYear } from "./FaceIdPanel";
import { PageShell } from "../auth/Shell";
import { AppIcon } from "../auth/AppIcon";
import { ICONS, MINI_APPS, PHOTO_CHECK_APP_IDS, USER_TYPE_LABELS } from "../auth/miniApps";
import Avatar from "../auth/Avatar";
import { makeAvatar, openPhoto, type Crop, type Working } from "./avatar";
import PhotoCropper from "./PhotoCropper";
import { Skel, Spinner } from "../core/loaders";
import { checkPasswordChange, passwordErrorMessage } from "./password";
import "./profile.css";

type TabId = "account" | "security" | "appearance" | "notifications" | "photocheck" | "devices";
const TABS: { id: TabId; label: string; note: string; icon: typeof Bell; accent: string }[] = [
  { id: "account", label: "Account", note: "Photo and details", icon: CircleUserRound, accent: "#15b8a6" },
  { id: "security", label: "Security", note: "Password and sign-ins", icon: ShieldCheck, accent: "#3b82f6" },
  { id: "appearance", label: "Appearance", note: "Light or dark", icon: Palette, accent: "#a45cf2" },
  { id: "notifications", label: "Notifications", note: "Email alerts", icon: Bell, accent: "#f0a020" },
  { id: "photocheck", label: "Face ID", note: "Photo check", icon: ScanFace, accent: "#17b8a8" },
  { id: "devices", label: "Devices", note: "Where you're signed in", icon: Laptop, accent: "#6688f0" },
];

function deviceLabel() {
  const ua = navigator.userAgent;
  const browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) && !/CriOS/.test(ua) ? "Chrome" : /CriOS/.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Mac OS X/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "Device";
  return { browser, os, mobile: /iPhone|iPad|Android/.test(ua) };
}

function SectionHead({ icon: Icon, accent, title, text }: { icon: typeof Bell; accent: string; title: string; text: string }) {
  return <div className="pp-head" style={{ "--accent": accent } as CSSProperties}>
    <AppIcon icon={Icon} />
    <div><h2>{title}</h2><p>{text}</p></div>
  </div>;
}

export default function ProfileApp() {
  const { profile, refreshAccess, logout, type, can } = useAuth();
  const [params, setParams] = useSearchParams();
  const [full, setFull] = useState<string | null>(null);
  const [photoNotice, setPhotoNotice] = useState("");
  const [photoError, setPhotoError] = useState("");
  const [busy, setBusy] = useState(false);
  const [photoBusy, setPhotoBusy] = useState<"" | "open" | "save" | "remove">("");
  const [draft, setDraft] = useState<Working | null>(null);
  const [pwOpen, setPwOpen] = useState(false);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [passwordNotice, setPasswordNotice] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const { choice: themeChoice, choose: pickTheme } = useThemeChoice();
  const [settings, setSettings] = useState<MySettings | null>(null);
  const [settingsError, setSettingsError] = useState("");
  const [notifyBusy, setNotifyBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const photoApps = PHOTO_CHECK_APP_IDS.filter((id) => can(id));

  useEffect(() => {
    let active = true;
    if (profile?.photo) getMyPhoto().then((result) => { if (active) setFull(result.dataUrl); }, () => undefined);
    return () => { active = false; };
  }, [profile?.photo]);

  useEffect(() => {
    let active = true;
    getMySettings().then((result) => { if (active) setSettings(result); }, (cause: unknown) => { if (active) setSettingsError(messageOf(cause, "Your settings could not be loaded.")); });
    return () => { active = false; };
  }, []);

  if (!profile) return null;
  const tabs = TABS.filter((t) => t.id !== "photocheck" || photoApps.length > 0);
  const wanted = params.get("tab") as TabId | null;
  const tab: TabId = wanted && tabs.some((t) => t.id === wanted) ? wanted : "account";
  const myApps = MINI_APPS.filter((app) => app.id !== "profile" && can(app.id));
  const dev = deviceLabel();

  async function choose(file: File | undefined) {
    if (input.current) input.current.value = "";
    if (!file) return;
    setPhotoBusy("open"); setPhotoError(""); setPhotoNotice("");
    try { setDraft(await openPhoto(file)); }
    catch (cause) { setPhotoError(messageOf(cause, "The photo could not be opened.")); } finally { setPhotoBusy(""); }
  }
  async function savePhoto(crop: Crop) {
    if (!draft) return;
    setPhotoBusy("save"); setPhotoError(""); setPhotoNotice("");
    try {
      const prepared = await makeAvatar(draft, crop);
      await setMyPhoto(prepared);
      setFull(`data:image/jpeg;base64,${prepared.photo}`);
      await refreshAccess();
      setDraft(null);
      setPhotoNotice("Your photo was updated.");
    } catch (cause) { setPhotoError(messageOf(cause, "The photo could not be saved.")); } finally { setPhotoBusy(""); }
  }
  async function remove() {
    setPhotoBusy("remove"); setPhotoError(""); setPhotoNotice("");
    try { await removeMyPhoto(); setFull(null); await refreshAccess(); setPhotoNotice("Your photo was removed."); }
    catch (cause) { setPhotoError(messageOf(cause, "The photo could not be removed.")); }
    finally { setPhotoBusy(""); }
  }
  async function changePassword(event: FormEvent) {
    event.preventDefault();
    const problem = checkPasswordChange({ current, next, confirm });
    setPasswordNotice("");
    if (problem) { setPasswordError(problem); return; }
    const account = auth.currentUser;
    if (!account?.email) { setPasswordError("Sign in again to change your password."); return; }
    setBusy(true); setPasswordError("");
    try {
      await reauthenticateWithCredential(account, EmailAuthProvider.credential(account.email, current));
      await updatePassword(account, next);
      setCurrent(""); setNext(""); setConfirm("");
      setPasswordNotice("Your password was changed.");
    } catch (cause) { setPasswordError(passwordErrorMessage(cause)); } finally { setBusy(false); }
  }
  async function toggleContactEmail() {
    if (!settings) return;
    const nextValue = !settings.notifications.contactEmail;
    setNotifyBusy(true); setSettingsError("");
    try { await setMyNotifications({ contactEmail: nextValue }); setSettings({ ...settings, notifications: { ...settings.notifications, contactEmail: nextValue } }); }
    catch (cause) { setSettingsError(messageOf(cause, "That setting could not be saved.")); }
    finally { setNotifyBusy(false); }
  }

  return <PageShell title="Profile" eyebrow="Settings" appId="profile" back>
    <div className="pp">
      <aside className="pp-rail">
        <div className="pp-me">
          <Avatar src={full ?? profile.photo} firstName={profile.firstName} lastName={profile.lastName} size={64} />
          <div className="pp-me-text">
            <strong>{profile.firstName} {profile.lastName}</strong>
            <span>{profile.email}</span>
            {type && <em className="pp-role">{USER_TYPE_LABELS[type]}</em>}
          </div>
        </div>
        <nav className="pp-tabs" aria-label="Settings sections">
          {tabs.map(({ id, label, note, icon: Icon, accent }) => <button key={id} type="button" className={tab === id ? "pp-tab active" : "pp-tab"} style={{ "--accent": accent } as CSSProperties} aria-current={tab === id ? "page" : undefined} onClick={() => setParams(id === "account" ? {} : { tab: id })}>
            <AppIcon icon={Icon} />
            <span className="pp-tab-text"><strong>{label}</strong><small>{note}</small></span>
          </button>)}
        </nav>
      </aside>

      <div className="pp-content">
        {tab === "account" && <section className="pp-card">
          <SectionHead icon={CircleUserRound} accent="#15b8a6" title="Account" text="Your photo and the details on your account." />
          {draft ? <div className="pp-block pp-cropblock"><PhotoCropper work={draft} saving={photoBusy === "save"} onSave={(crop) => void savePhoto(crop)} onCancel={() => { setDraft(null); setPhotoError(""); }} />
            {photoError && <div className="portal-status error" role="alert">{photoError}</div>}</div>
          : <div className="pp-block pp-photo">
            <span className={photoBusy === "remove" ? "pp-avatar-wrap is-busy" : "pp-avatar-wrap"}>
              <Avatar src={full ?? profile.photo} firstName={profile.firstName} lastName={profile.lastName} size={88} />
              {photoBusy === "remove" && <span className="pp-avatar-spin"><Spinner size={24} /></span>}
            </span>
            <div className="pp-photo-copy">
              <h3>Profile photo</h3>
              <p>JPEG, PNG, WebP or HEIC, up to 40 MB. Big phone photos are fine: they are shrunk on your device, and you crop them to a circle next. Only you can change it.</p>
              <input ref={input} type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif" hidden onChange={(event) => void choose(event.target.files?.[0])} />
              <div className="portal-row">
                <button type="button" disabled={!!photoBusy} aria-busy={photoBusy === "open"} onClick={() => input.current?.click()}>{photoBusy === "open" ? <Spinner size={16} /> : <Camera size={16} aria-hidden="true" />} {photoBusy === "open" ? "Preparing photo…" : profile.photo ? "Replace photo" : "Upload photo"}</button>
                {profile.photo && <button type="button" disabled={!!photoBusy} aria-busy={photoBusy === "remove"} onClick={() => void remove()}>{photoBusy === "remove" ? <><Spinner size={16} /> Removing…</> : "Remove"}</button>}
              </div>
              {photoNotice && <div className="portal-status success" role="status">{photoNotice}</div>}
              {photoError && <div className="portal-status error" role="alert">{photoError}</div>}
            </div>
          </div>}
          <div className="pp-block">
            <h3>Your details</h3>
            <p className="pp-muted">A super admin sets your name and email.</p>
            <dl className="pp-facts">
              <div><dt>First name</dt><dd>{profile.firstName}</dd></div>
              <div><dt>Last name</dt><dd>{profile.lastName}</dd></div>
              <div><dt>Email</dt><dd>{profile.email}</dd></div>
              <div><dt>Account type</dt><dd>{type ? USER_TYPE_LABELS[type] : "—"}</dd></div>
            </dl>
          </div>
          <div className="pp-block">
            <h3>Your mini apps</h3>
            <ul className="pp-apps">{myApps.map((app) => { const Icon = ICONS[app.icon]; return <li key={app.id} style={{ "--accent": app.accent } as CSSProperties}><AppIcon icon={Icon} /><span>{app.name}</span></li>; })}</ul>
          </div>
        </section>}

        {tab === "security" && <section className="pp-card">
          <SectionHead icon={ShieldCheck} accent="#3b82f6" title="Security" text="Keep your account safe." />
          <div className="pp-block pp-disclosure">
            <button type="button" className="pp-disclosure-btn" aria-expanded={pwOpen} onClick={() => setPwOpen((o) => !o)}>
              <span className="pp-mini-icon" style={{ "--accent": "#3b82f6" } as CSSProperties}><KeyRound size={18} aria-hidden="true" /></span>
              <span className="pp-disclosure-text"><strong>Change password</strong><small>Enter your current password, then a new one.</small></span>
              <ChevronDown size={20} aria-hidden="true" className={pwOpen ? "pp-chev open" : "pp-chev"} />
            </button>
            {pwOpen && <form onSubmit={changePassword} className="pp-form">
              <label>Current password<input type="password" value={current} onChange={(event) => setCurrent(event.target.value)} autoComplete="current-password" /></label>
              <label>New password<input type="password" value={next} onChange={(event) => setNext(event.target.value)} autoComplete="new-password" /></label>
              <label>Confirm new password<input type="password" value={confirm} onChange={(event) => setConfirm(event.target.value)} autoComplete="new-password" /></label>
              {passwordNotice && <div className="portal-status success" role="status">{passwordNotice}</div>}
              {passwordError && <div className="portal-status error" role="alert">{passwordError}</div>}
              <button className="button-primary" type="submit" disabled={busy}>{busy ? <><Spinner />Changing…</> : "Change password"}</button>
            </form>}
          </div>
          <div className="pp-block">
            <h3>Your recent sign-ins</h3>
            <p className="pp-muted">{settings ? `${settings.loginCount} ${settings.loginCount === 1 ? "sign-in" : "sign-ins"} since Dec 11, 2026. If one isn't you, change your password.` : <Skel w="70%" h={14} />}</p>
            {!settings && !settingsError && <ul className="pp-signins" aria-busy="true" aria-label="Loading sign-ins">{[0, 1, 2].map((i) => <li key={i}><Skel w={36} h={36} r={10} /><span><Skel w="60%" h={13} /><Skel w="40%" h={11} className="ld-gap" /></span><Skel w={74} h={12} /></li>)}</ul>}
            {settingsError && <div className="portal-status error" role="alert">{settingsError}</div>}
            {settings && (settings.signIns.length ? <ul className="pp-signins">{settings.signIns.map((row) => <li key={row.id}>
              <span className="pp-mini-icon" style={{ "--accent": "#3b82f6" } as CSSProperties}>{row.device?.mobile ? <Smartphone size={18} aria-hidden="true" /> : <Monitor size={18} aria-hidden="true" />}</span>
              <span><strong>{[row.device?.kind, row.device?.browser].filter(Boolean).join(" · ") || "Unknown device"}</strong><small>{row.area} (IP area)</small></span>
              <time dateTime={row.at ?? undefined}>{withYear(row.at)}</time>
            </li>)}</ul> : <p className="pp-muted">No sign-ins recorded yet. Your next sign-in shows here.</p>)}
          </div>
        </section>}

        {tab === "appearance" && <section className="pp-card">
          <SectionHead icon={Palette} accent="#a45cf2" title="Appearance" text="Choose how the site looks on this device." />
          <div className="pp-choices" role="radiogroup" aria-label="Theme">
            {([["light", "Light", Sun], ["dark", "Dark", Moon], ["system", "Match device", SunMoon]] as const).map(([id, label, Icon]) => <button key={id} type="button" role="radio" aria-checked={themeChoice === id} className={themeChoice === id ? "pp-choice active" : "pp-choice"} onClick={() => pickTheme(id as ThemeChoice)}>
              <span className={`pp-preview pp-preview-${id}`} aria-hidden="true"><span /><span /><span /></span>
              <span className="pp-choice-label"><Icon size={16} aria-hidden="true" /> {label}</span>
            </button>)}
          </div>
          <p className="pp-muted">Saved on this device. Match device follows your phone or computer&rsquo;s light or dark setting. The sun and moon button in the top bar switches it too.</p>
        </section>}

        {tab === "notifications" && <section className="pp-card">
          <SectionHead icon={Bell} accent="#f0a020" title="Notifications" text="Choose which emails you get." />
          {settingsError && <div className="portal-status error" role="alert">{settingsError}</div>}
          {!settings ? <div className="pp-block pp-line" aria-busy="true"><Skel w={36} h={36} r={10} /><span className="pp-disclosure-text"><Skel w="55%" h={14} /><Skel w="80%" h={11} className="ld-gap" /></span><Skel w={46} h={26} r={13} /></div> : settings.notifications.contactAvailable ? <div className="pp-block pp-line">
            <span className="pp-mini-icon" style={{ "--accent": "#2899f5" } as CSSProperties}><Bell size={18} aria-hidden="true" /></span>
            <span className="pp-disclosure-text"><strong>New Contact Form message</strong><small>An email to {profile.email} when someone sends a message on uniqenergy.com.</small></span>
            <span className="ld-inline">{notifyBusy && <Spinner size={16} />}<button type="button" role="switch" aria-checked={settings.notifications.contactEmail} aria-label="New Contact Form message email" disabled={notifyBusy} className={settings.notifications.contactEmail ? "pp-switch on" : "pp-switch"} onClick={() => void toggleContactEmail()}><span /></button></span>
          </div> : <p className="pp-muted">None of your mini apps send emails yet. When you get Contact Form, its email setting shows here.</p>}
        </section>}

        {tab === "photocheck" && <section className="pp-card">
          <SectionHead icon={ScanFace} accent="#17b8a8" title="Face ID" text="The reference face your photo checks are matched against." />
          {photoApps.map((id) => <FaceIdPanel key={id} app={id} />)}
        </section>}

        {tab === "devices" && <section className="pp-card">
          <SectionHead icon={Laptop} accent="#6688f0" title="Devices" text="Where you're signed in." />
          <div className="pp-block pp-line">
            <span className="pp-mini-icon" style={{ "--accent": "#6688f0" } as CSSProperties}>{dev.mobile ? <Smartphone size={18} aria-hidden="true" /> : <Monitor size={18} aria-hidden="true" />}</span>
            <span className="pp-disclosure-text"><strong>{dev.browser} on {dev.os}</strong><small>This device</small></span>
            <span className="pp-pill">Current</span>
          </div>
          <p className="pp-muted">Other devices: coming soon. For now, your recent sign-ins (with device) are under Security, and Log out below signs out this device.</p>
        </section>}

        <button type="button" className="portal-logout pp-logout" onClick={() => void logout()}><LogOut size={17} aria-hidden="true" /> Log out</button>
      </div>
    </div>
  </PageShell>;
}
