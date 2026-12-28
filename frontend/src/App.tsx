import { Component, lazy, Suspense, useEffect, type ReactNode } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import Landing from "./pages/landing";
import { Failed, Spinner } from "./components/ui";
import { Shell } from "./components/shell";
const pick = <T extends Record<string, any>>(load: () => Promise<T>, k: keyof T) => lazy(async () => ({ default: (await load())[k] }));
const Auth = lazy(() => import("./pages/Auth")), Dash = () => import("./pages/app/Dashboard"), Find = () => import("./pages/app/FindAll"), Me = () => import("./pages/app/Personal"), Biz = () => import("./pages/app/Business"), Guest = () => import("./pages/guest");
const Dashboard = pick(Dash, "default"), NewEvent = pick(Dash, "NewEvent"), EventPage = lazy(() => import("./pages/app/EventPage")), FindAll = pick(Find, "FindAll"), Memories = pick(Me, "Memories"), Collections = pick(Me, "Collections"), CollectionPage = pick(Me, "CollectionPage"), Notifications = pick(Me, "Notifications"), Privacy = pick(Me, "Privacy"), Profile = pick(Me, "Profile"), Scan = pick(Me, "Scan"), Studio = pick(Biz, "Studio"), Admin = pick(Biz, "Admin"), Door = pick(Guest, "Door"), GuestEvent = pick(Guest, "GuestEvent"), SharePage = pick(Guest, "SharePage"), Wall = pick(Guest, "Wall");
class Catch extends Component<{ children: ReactNode; at: string }, { e: Error | null }> { state = { e: null as Error | null }; static getDerivedStateFromError(e: Error) { return { e }; } componentDidUpdate(p: { at: string }) { if (p.at !== this.props.at && this.state.e) this.setState({ e: null }); } render() { return this.state.e ? <div className="wrap py-24"><Failed error={new Error("This page hit a problem. Reload it, or go back.")} retry={() => location.reload()} /></div> : this.props.children; } }
export function App() {
  const { pathname } = useLocation(); useEffect(() => { window.scrollTo({ top: 0, behavior: "instant" }); }, [pathname]);
  return <Catch at={pathname}><Suspense fallback={<Spinner />}><Routes>
    <Route path="/" element={<Landing />} /><Route path="/login" element={<Auth key="l" start="login" />} /><Route path="/register" element={<Auth key="r" start="register" />} />
    <Route path="/app" element={<Shell />}><Route index element={<Dashboard />} /><Route path="events/new" element={<NewEvent />} /><Route path="events/:id" element={<EventPage />} /><Route path="memories" element={<Memories />} /><Route path="collections" element={<Collections />} /><Route path="collections/:id" element={<CollectionPage />} /><Route path="notifications" element={<Notifications />} /><Route path="privacy" element={<Privacy />} /><Route path="profile" element={<Profile />} /><Route path="find" element={<FindAll />} /><Route path="scan" element={<Scan />} /><Route path="studio" element={<Studio />} /><Route path="admin" element={<Admin />} /></Route>
    <Route path="/e/:token" element={<Door />} /><Route path="/g/:id/:tab?" element={<GuestEvent />} /><Route path="/s/:token" element={<SharePage />} /><Route path="/wall/:id" element={<Wall />} /><Route path="*" element={<Navigate to="/" replace />} />
  </Routes></Suspense></Catch>;
}
