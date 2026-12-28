import type { ReactNode } from "react";
import { Link, Navigate, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, Building2, CalendarDays, FolderHeart, Images, LogOut, ScanFace, ScanQrCode, ShieldCheck, ShieldHalf, UserRound } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { dropSocket, useAct, useLive, useMe } from "@/hooks";
import { Glow, Logo } from "@/components/brand";
import { Button, Menu, MenuItem, Spinner } from "@/components/ui";
import { ThemeButton } from "@/pages/landing";
const TABS = [["/app", "Events", CalendarDays], ["/app/memories", "Memories", Images], ["/app/collections", "Collections", FolderHeart]] as const;
export function Shell() {
  const { data: me, isPending } = useMe(), loc = useLocation(), nav = useNavigate(), qc = useQueryClient();
  const n = useQuery({ queryKey: ["notifications"], queryFn: () => api.get<{ unread: number }>("/notifications"), enabled: !!me });
  useLive(null, { notification: (x: { title: string; link?: string }) => { void qc.invalidateQueries({ queryKey: ["notifications"] }); toast(x.title, x.link ? { action: { label: "Open", onClick: () => nav(x.link!) } } : undefined); } });
  const out = useAct(() => api.post("/auth/logout"), { then: () => { dropSocket(); qc.clear(); nav("/"); } });
  if (isPending) return <Spinner />; if (!me) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  const unread = n.data?.unread ?? 0, studio = me.orgs.some((o) => o.role !== "PHOTOGRAPHER");
  const item = (to: string, label: string, Icon: typeof Images, mobile: boolean) => <NavLink key={to} to={to} end={to === "/app"} className={({ isActive }) => cn("flex items-center justify-center rounded-full transition-colors", mobile ? "h-15 flex-1 flex-col gap-1 text-[.82rem] leading-none" : "h-11 gap-2 px-5 leading-none", isActive ? "g-brand font-medium text-white shadow-[inset_0_1px_0_rgb(255_255_255/.35)]" : "text-soft hover:text-ink")}><Icon className="size-5" />{label}</NavLink>;
  return (
    <><Glow /><header className="sticky top-3 z-40"><div className="wrap"><div className="glass-deep flex items-center gap-1 rounded-full py-1.5 pl-5 pr-1.5"><Link to="/app" aria-label="Your events" className="mr-auto"><Logo /></Link>
      <nav aria-label="Main" className="mr-auto hidden gap-1 lg:flex">{TABS.map(([t, l, I]) => item(t, l, I, false))}</nav><ThemeButton />
      <Button asChild variant="ghost" size="icon"><Link to="/app/notifications" aria-label={unread ? `Notifications, ${unread} new` : "Notifications"}><Bell />{unread > 0 && <span className="absolute right-1.5 top-1.5 size-3 rounded-full bg-yellow" />}</Link></Button>
      <Menu trigger={<button aria-label="Account" className="g-party grid size-11 place-items-center rounded-full font-display text-lg font-bold leading-none text-white">{me.name[0]?.toUpperCase()}</button>}>
        <div className="px-3 py-2"><p className="font-medium">{me.name}</p><p className="text-sm text-soft">{me.email}</p></div>
        <MenuItem onSelect={() => nav("/app/find")}><ScanFace />Find me in all events</MenuItem><MenuItem onSelect={() => nav("/app/scan")}><ScanQrCode />Scan a QR code</MenuItem>{(studio || !me.orgs.length) && <MenuItem onSelect={() => nav("/app/studio")}><Building2 />Studio</MenuItem>}{me.platformRole === "SUPER_ADMIN" && <MenuItem onSelect={() => nav("/app/admin")}><ShieldHalf />Platform admin</MenuItem>}
        <MenuItem onSelect={() => nav("/app/profile")}><UserRound />Profile</MenuItem><MenuItem onSelect={() => nav("/app/privacy")}><ShieldCheck />Privacy</MenuItem><MenuItem onSelect={() => out.mutate()}><LogOut />Sign out</MenuItem></Menu></div></div></header>
      <main className="wrap pb-40 pt-10 lg:pb-24 lg:pt-14"><Outlet /></main>
      <nav aria-label="Main" className="glass-deep fixed inset-x-4 bottom-[calc(.75rem+env(safe-area-inset-bottom))] z-40 mx-auto flex max-w-md items-center gap-1 rounded-full p-1.5 lg:hidden">{TABS.slice(0, 2).map(([t, l, I]) => item(t, l, I, true))}<Link to="/app/scan" aria-label="Scan a QR code" className="grid size-15 shrink-0 place-items-center rounded-full bg-yellow text-black"><ScanQrCode className="size-7" /></Link>{TABS.slice(2).map(([t, l, I]) => item(t, l, I, true))}</nav></>
  );
}
export const Head = ({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) => <div className="mb-8 flex flex-wrap items-end justify-between gap-5 lg:mb-10"><div className="min-w-0"><h1 className="text-[clamp(2.6rem,6vw,4.75rem)]">{title}</h1>{sub && <p className="mt-3 max-w-2xl text-lg text-soft">{sub}</p>}</div>{children && <div className="flex flex-wrap gap-3">{children}</div>}</div>;
