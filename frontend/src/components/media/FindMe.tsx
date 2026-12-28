import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Camera, Check, ImageUp, ShieldCheck, X } from "lucide-react";
import type { EventDTO, MediaDTO } from "@palzoo/shared";
import { api } from "@/lib/api";
import { count, day, secs } from "@/lib/utils";
import { useAct } from "@/hooks";
import { Button, Chips, Empty, Failed, Modal, Panel, Select, Spinner } from "@/components/ui";
import { Bloom } from "@/components/brand";
import { MediaGrid } from ".";
interface State { available: boolean; consented: boolean; searched: boolean; expiresAt: string | null; indexed: number }
type Match = MediaDTO & { match: { id: string; confident: boolean; status: string; atSeconds?: number } };
export function FindMe({ event }: { event: EventDTO }) {
  const st = useQuery({ queryKey: ["face", event.id], queryFn: () => api.get<State>(`/events/${event.id}/face`), enabled: event.caps.includes("face"), retry: false }), [ok, setOk] = useState(false), [days, setDays] = useState("30"), [again, setAgain] = useState(false), [gone, setGone] = useState(false);
  const refresh = [["face", event.id], ["matches", event.id], ["memories"]];
  const agree = useAct(() => api.post(`/events/${event.id}/face/consent`, { accept: true, retentionDays: +days }), { refresh });
  const find = useAct((b: Blob) => { const f = new FormData(); f.set("selfie", b, "selfie.jpg"); return api.post<{ candidates: number }>(`/events/${event.id}/face/search`, f); }, { done: (r) => (r.candidates ? `${count(r.candidates, "possible photo")} of you` : "No matches yet"), refresh, then: () => setAgain(false) });
  const wipe = useAct(() => api.del(`/events/${event.id}/face`), { done: "Your face data is deleted", refresh, then: () => { setGone(false); setOk(false); } });
  if (!event.caps.includes("face")) return <Empty title="Face matching is off for this event" action={event.caps.includes("manage") && <Button asChild variant="cta"><Link to={`/app/events/${event.id}?tab=settings`}>Turn it on in settings</Link></Button>}>{event.caps.includes("manage") ? "When it’s on, guests can agree to it and find their own photos." : "Browse the albums instead, or ask the organiser."}</Empty>;
  if (st.isPending) return <Spinner />; if (st.error) return <Failed error={st.error} retry={() => void st.refetch()} />;
  const s = st.data;
  if (!s.available) return <Empty title="Face matching isn’t available right now">The matching service is offline, so there’s nothing to show. Your photos are still in the gallery.</Empty>;
  if (!s.consented) return (
    <div className="relative overflow-hidden rounded-panel"><div className="g-ice absolute inset-0 opacity-90" /><Bloom className="absolute -bottom-1/2 -right-1/3 w-[60rem] max-w-none opacity-40" />
      <div className="relative grid gap-8 p-5 text-white sm:p-10 lg:grid-cols-2 lg:p-14"><div><h2 className="text-[clamp(2.2rem,5vw,4rem)]">Find every photo you’re in</h2><p className="mt-4 max-w-md text-xl">Take one selfie. We compare it with faces in this event only.</p></div>
        <div data-theme="dark" className="glass-deep rounded-panel p-5 text-white sm:p-7"><h3 className="flex items-center gap-2 text-2xl"><ShieldCheck className="size-7" />Before you start</h3><ul className="mt-4 grid list-disc gap-2 pl-5"><li>We turn your selfie into a face template, then discard the selfie.</li><li>The template is encrypted and used only for this event.</li><li>Only you can see your matches.</li><li>You can delete everything at any time, here or in Privacy.</li></ul>
          <label className="mt-5 flex items-center justify-between gap-4">Delete it automatically after<Select value={days} onChange={(e) => setDays(e.target.value)} className="w-32 shrink-0"><option value="1">1 day</option><option value="7">7 days</option><option value="30">30 days</option><option value="90">90 days</option></Select></label>
          <label className="mt-4 flex cursor-pointer items-start gap-3"><input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} className="mt-1 size-5 accent-magenta" /><span>I agree to face matching for this event, and I’ll only use a selfie of myself.</span></label>
          <Button variant="cta" className="mt-5 w-full" disabled={!ok} busy={agree.isPending} onClick={() => agree.mutate()}>Continue to selfie</Button></div></div></div>);
  return (
    <div className="grid gap-6">
      {!s.searched || again ? <Selfie busy={find.isPending} onPhoto={(b) => find.mutate(b)} /> : <Matches event={event} />}
      <Panel className="flex flex-wrap items-center justify-between gap-4"><p className="max-w-xl">{s.expiresAt ? `Your face template deletes itself on ${day(s.expiresAt)}. Until then, new photos of you are added here.` : "You’ve agreed to face matching. Nothing is stored until you take a selfie."}</p><div className="flex flex-wrap gap-2">{s.searched && <Button size="sm" onClick={() => setAgain(!again)}>{again ? "Back to photos" : "Use a new selfie"}</Button>}<Button size="sm" variant="danger" onClick={() => setGone(true)}>Delete my face data</Button></div></Panel>
      <Modal open={gone} onOpenChange={setGone} title="Delete your face data?" description="Your template, your matches and your consent for this event are removed now. Photos stay in the gallery."><div className="flex justify-end gap-3"><Button onClick={() => setGone(false)}>Cancel</Button><Button variant="danger" busy={wipe.isPending} onClick={() => wipe.mutate()}>Delete my face data</Button></div></Modal>
    </div>);
}
export function Selfie({ onPhoto, busy }: { onPhoto(b: Blob): void; busy: boolean }) {
  const video = useRef<HTMLVideoElement>(null), stream = useRef<MediaStream | null>(null), file = useRef<HTMLInputElement>(null), [cam, setCam] = useState<"off" | "on" | "denied">("off");
  const stop = () => { stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; }; useEffect(() => stop, []);
  const start = async () => { try { stream.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 1280 } } }); setCam("on"); requestAnimationFrame(() => { if (video.current) video.current.srcObject = stream.current; }); } catch { setCam("denied"); } };
  const snap = () => { const v = video.current!, c = document.createElement("canvas"); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext("2d")!.drawImage(v, 0, 0); c.toBlob((b) => b && onPhoto(b), "image/jpeg", 0.92); };
  return <Panel className="grid justify-items-center gap-6 text-center"><div className="g-party rounded-full p-1.5"><div className="grid size-64 place-items-center overflow-hidden rounded-full bg-black text-white sm:size-80">{cam === "on" ? <video ref={video} autoPlay playsInline muted className="size-full -scale-x-100 object-cover" /> : <p className="max-w-44">{cam === "denied" ? "The camera is blocked. Choose a photo instead." : "Face the light. Take off sunglasses."}</p>}</div></div>
    <div className="flex flex-wrap justify-center gap-3">{cam === "on" ? <Button variant="cta" busy={busy} onClick={snap}><Camera />{busy ? "Looking for you" : "Take selfie"}</Button> : <Button variant="cta" onClick={start}><Camera />Open camera</Button>}<Button busy={busy && cam !== "on"} onClick={() => file.current?.click()}><ImageUp />Choose a photo</Button><input ref={file} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-label="Choose a selfie" onChange={(e) => { const f = e.target.files?.[0]; if (f) onPhoto(f); e.target.value = ""; }} /></div></Panel>;
}
function Matches({ event }: { event: EventDTO }) {
  const [view, setView] = useState<"all" | "group">("all"), q = useQuery({ queryKey: ["matches", event.id, view], queryFn: () => api.get<Match[]>(`/events/${event.id}/face/matches${view === "group" ? "?group=1" : ""}`) });
  const act = useAct((a: { id: string; status: string }) => api.patch(`/face/matches/${a.id}`, { status: a.status }), { refresh: [["matches", event.id], ["memories"]] });
  if (q.isPending) return <Spinner />; if (q.error) return <Failed error={q.error} />;
  const grid = (items: Match[]) => <MediaGrid items={items} event={event} overlay={(m) => { const x = (m as Match).match; return <div className="flex gap-1.5">{x.atSeconds != null && <span className="rounded-full bg-black/70 px-2.5 py-2 text-sm leading-none text-white">at {secs(x.atSeconds)}</span>}{x.status !== "CONFIRMED" && <><button onClick={() => act.mutate({ id: x.id, status: "REJECTED" })} className="glass-deep flex h-11 flex-1 items-center justify-center gap-1 rounded-full text-sm"><X className="size-4" />Not me</button><button aria-label="Yes, this is me" onClick={() => act.mutate({ id: x.id, status: "CONFIRMED" })} className="grid size-11 place-items-center rounded-full bg-yellow text-black"><Check className="size-5" /></button></>}</div>; }} />;
  const sure = q.data.filter((m) => m.match.confident || m.match.status === "CONFIRMED"), maybe = q.data.filter((m) => !sure.includes(m));
  return <div className="grid gap-6"><Chips label="Matches" value={view} onChange={setView} options={[{ value: "all", label: "All my photos" }, { value: "group", label: "Group photos" }]} />
    {!q.data.length ? <Empty title={view === "group" ? "No group photos of you yet" : "No photos of you yet"}>New photos are checked as they arrive. A clearer selfie can help too.</Empty> : <>{sure.length > 0 && <section><h3 className="mb-3 text-2xl">{count(sure.length, "photo")} of you</h3>{grid(sure)}</section>}{maybe.length > 0 && <section><h3 className="mb-1 text-2xl">Could be you</h3><p className="mb-3 text-soft">Less certain. Tell us which ones are right.</p>{grid(maybe)}</section>}</>}</div>;
}
