import { useCallback, useEffect, useRef, useState } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { listFaceRequests, listUsers, messageOf, type FaceRequestRow, type UserRecord } from "../core/api";
import { previewUsers } from "../auth/preview";
import UserRows from "./UserRows";
import UserPage from "./UserPage";
import CompanyLog from "./CompanyLog";
import Requests, { type RequestsState } from "./Requests";
import UserFormPage from "./UserForm";
import { AccessLogEntry } from "./AccessLog";
import Toasts, { type Toast, type ToastTone } from "./Toasts";
import "./users.css";

/** User Access: `/users`, `/users/disabled`, `/users/access-log`, `/users/requests`, `/users/new`, `/users/:uid/:tab?` and `/users/:uid/edit`.
 *  The user list and the Face ID requests are loaded once and shared. */
export default function UsersApp() {
  const [users, setUsers] = useState<UserRecord[]>(() => previewUsers() ?? []);
  const [loading, setLoading] = useState(() => previewUsers() == null);
  const [error, setError] = useState("");
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => setToasts((items) => items.filter((item) => item.id !== id)), []);
  const toast = useCallback((tone: ToastTone, text: string) => {
    const id = nextId.current++;
    setToasts((items) => [...items.slice(-2), { id, tone, text }]);
    window.setTimeout(() => dismiss(id), tone === "error" ? 8000 : 4500);
  }, [dismiss]);
  const reload = useCallback(async () => {
    if (previewUsers()) return;
    setLoading(true);
    try { setUsers((await listUsers()).users); setError(""); } catch (cause) { setError(messageOf(cause, "Users could not be loaded.")); } finally { setLoading(false); }
  }, []);
  useEffect(() => {
    if (previewUsers()) return;
    let active = true;
    listUsers().then((result) => { if (active) { setUsers(result.users); setLoading(false); } }, (cause: unknown) => { if (active) { setError(messageOf(cause, "Users could not be loaded.")); setLoading(false); } });
    return () => { active = false; };
  }, []);

  const [faceRequests, setFaceRequests] = useState<FaceRequestRow[]>([]);
  const [requestsLoading, setRequestsLoading] = useState(() => previewUsers() == null);
  const [requestsError, setRequestsError] = useState("");
  const reloadRequests = useCallback(async () => {
    try { setFaceRequests((await listFaceRequests()).requests); setRequestsError(""); } catch (cause) { setRequestsError(messageOf(cause, "Face ID requests could not be loaded.")); } finally { setRequestsLoading(false); }
  }, []);
  useEffect(() => {
    if (previewUsers()) return;
    let active = true;
    listFaceRequests().then((result) => { if (active) { setFaceRequests(result.requests); setRequestsLoading(false); } }, (cause: unknown) => { if (active) { setRequestsError(messageOf(cause, "Face ID requests could not be loaded.")); setRequestsLoading(false); } });
    return () => { active = false; };
  }, []);
  const requests: RequestsState = { rows: faceRequests, loading: requestsLoading, error: requestsError, reload: reloadRequests };

  const shared = { users, loading, error, reload, toast };
  const counts = { users: users.filter((u) => !u.disabled).length, disabled: users.filter((u) => u.disabled).length, requests: faceRequests.filter((r) => r.status === "pending").length };
  return <>
    <Routes>
      <Route index element={<UserRows users={users} disabled={false} counts={counts} loading={loading} />} />
      <Route path="disabled" element={<UserRows users={users} disabled counts={counts} loading={loading} />} />
      <Route path="requests" element={<Requests counts={counts} requests={requests} toast={toast} />} />
      <Route path="new" element={<UserFormPage {...shared} />} />
      <Route path=":uid/edit" element={<UserFormPage {...shared} />} />
      <Route path="access-log" element={<CompanyLog users={users} counts={counts} />} />
      <Route path="access-log/:app/:id" element={<AccessLogEntry />} />
      <Route path=":uid/:tab?" element={<UserPage users={users} loading={loading} reload={reload} requests={requests} toast={toast} />} />
      <Route path="*" element={<Navigate to="/users" replace />} />
    </Routes>
    <Toasts items={toasts} dismiss={dismiss} />
  </>;
}
