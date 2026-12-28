import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import * as D from "@radix-ui/react-dialog";
import { AnimatePresence, motion } from "framer-motion";
import { Check, ChevronLeft, ChevronRight, CircleAlert, Clock, Copy, Download, Ellipsis, Flag, FolderPlus, Heart, Images, Info, Play, Share2, Sparkles, Trash2, X } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import type { EventDTO, Highlight, MediaDTO } from "@palzoo/shared";
import { api, downloadFile, downloadOriginal } from "@/lib/api";
import { bytes, cn, copy, count, day, secs } from "@/lib/utils";
import { useAct, useFavorite, useMe } from "@/hooks";
import { Button, Field, Input, Menu, MenuItem, Modal, Select, Tag, Toggle } from "@/components/ui";
import { QrArt } from "@/components/QrArt";

const useColumns = () => { const get = () => (innerWidth < 640 ? 2 : innerWidth < 1024 ? 3 : innerWidth < 1700 ? 4 : 6), [n, set] = useState(get); useEffect(() => { const f = () => set(get()); addEventListener("resize", f); return () => removeEventListener("resize", f); }, []); return n; };
/** Shortest-column masonry. Loaded photos never jump when the next page arrives. */
export function packColumns(items: MediaDTO[], n: number) { const cols = Array.from({ length: n }, () => ({ h: 0, items: [] as MediaDTO[] })); for (const m of items) { const c = cols.reduce((a, b) => (b.h < a.h - 0.001 ? b : a)); c.items.push(m); c.h += m.height / m.width; } return cols.map((c) => c.items); }

interface GridProps { items: MediaDTO[]; event?: EventDTO; more?: () => void; hasMore?: boolean; loading?: boolean; overlay?: (m: MediaDTO) => ReactNode; selected?: Set<string>; onSelect?: (id: string) => void; downloadVia?: (id: string) => string; readOnly?: boolean }
export function MediaGrid({ items, event, more, hasMore, loading, overlay, selected, onSelect, downloadVia, readOnly }: GridProps) {
  const n = useColumns(), cols = useMemo(() => packColumns(items, n), [items, n]), [open, setOpen] = useState<string | null>(null), end = useRef<HTMLDivElement>(null), fn = useRef(more); fn.current = more;
  useEffect(() => { if (!hasMore || !end.current) return; const o = new IntersectionObserver(([e]) => e!.isIntersecting && fn.current?.(), { rootMargin: "1200px" }); o.observe(end.current); return () => o.disconnect(); }, [hasMore, items.length]);
  return (
    <>
      <div className="flex gap-2 sm:gap-3">{cols.map((col, i) => <div key={i} className="flex min-w-0 flex-1 flex-col gap-2 sm:gap-3">{col.map((m) => <Tile key={m.id} m={m} on={selected?.has(m.id)} selecting={!!onSelect} onClick={() => (onSelect ? onSelect(m.id) : setOpen(m.id))}>{overlay?.(m)}</Tile>)}</div>)}</div>
      <div ref={end} className="h-px" />{loading && <p className="py-8 text-center text-soft" role="status">Loading more</p>}
      <Viewer items={items} id={open} setId={setOpen} event={event} downloadVia={downloadVia} readOnly={readOnly} />
    </>
  );
}
function Tile({ m, on, selecting, onClick, children }: { m: MediaDTO; on?: boolean; selecting?: boolean; onClick(): void; children?: ReactNode }) {
  const [ready, setReady] = useState(false);
  return (
    <figure className="group relative overflow-hidden rounded-photo" style={{ aspectRatio: `${m.width}/${m.height}`, background: m.color, contentVisibility: "auto", containIntrinsicSize: "auto 260px" }}>
      <button onClick={onClick} aria-pressed={selecting ? !!on : undefined} aria-label={`${selecting ? "Select" : "Open"} ${m.caption || m.filename}`} className="absolute inset-0 focus-visible:-outline-offset-4">
        {m.thumbUrl ? <img src={m.thumbUrl} alt={m.caption || `Photo by ${m.uploadedBy}`} loading="lazy" decoding="async" onLoad={() => setReady(true)} className={cn("size-full object-cover transition duration-500 group-hover:scale-[1.03]", ready ? "opacity-100" : "opacity-0")} /> : <span className="grid size-full place-items-center p-3 text-center text-sm text-white">{m.status === "FAILED" ? <><CircleAlert />Couldn’t prepare this file</> : <><Clock />Preparing</>}</span>}
        {m.kind === "VIDEO" && <span className="absolute bottom-2 left-2 flex items-center gap-1 rounded-full bg-black/70 px-2.5 py-1 text-sm leading-none text-white"><Play className="size-3.5 fill-current" />{m.duration ? secs(m.duration) : ""}</span>}
        {m.favorite && !selecting && <Heart className="absolute right-2.5 top-2.5 size-5 fill-magenta text-magenta drop-shadow" aria-label="Favourite" />}
        {selecting && <span className={cn("absolute right-2 top-2 grid size-7 place-items-center rounded-full border-2 border-white", on ? "bg-magenta" : "bg-black/40")}>{on && <Check className="size-4 text-white" />}</span>}
        {on && <span className="absolute inset-0 rounded-photo ring-4 ring-inset ring-magenta" />}
      </button>
      {(m.moderation === "PENDING" || m.quality?.blurry || m.quality?.duplicateOf) && <div className="pointer-events-none absolute left-2 top-2 flex flex-wrap gap-1">{m.moderation === "PENDING" && <Tag tone="warn" className="px-2 text-sm">Waiting</Tag>}{m.quality?.blurry && <Tag className="bg-black/70 px-2 text-sm text-white">Blurred</Tag>}{m.quality?.duplicateOf && <Tag className="bg-black/70 px-2 text-sm text-white">Duplicate</Tag>}</div>}
      {children && <div className="absolute inset-x-1.5 bottom-1.5">{children}</div>}
    </figure>
  );
}
function Viewer({ items, id, setId, event, downloadVia, readOnly }: { items: MediaDTO[]; id: string | null; setId(v: string | null): void; event?: EventDTO; downloadVia?: (id: string) => string; readOnly?: boolean }) {
  const i = items.findIndex((m) => m.id === id), m = items[i], [share, setShare] = useState(false), [save, setSave] = useState(false), [info, setInfo] = useState(false), [sure, setSure] = useState(false), [liked, setLiked] = useState<Record<string, boolean>>({});
  const { data: me } = useMe(), fav = useFavorite(), go = useCallback((d: number) => { const n = items[i + d]; if (n) setId(n.id); }, [items, i, setId]);
  const film = useRef<HTMLVideoElement>(null), hl = useQuery({ queryKey: ["media-one", m?.id], queryFn: () => api.get<{ highlights: Highlight[] }>(`/media/${m!.id}`), enabled: m?.kind === "VIDEO" && !readOnly });
  const refresh = [["media", event?.id], ["event", event?.id], ["memories"]];
  const get = useAct((x: string) => downloadOriginal(x, downloadVia?.(x))), report = useAct((x: string) => api.post(`/media/${x}/report`), { done: "Reported. It’s hidden until the organiser checks it.", refresh, then: () => setId(null) }), del = useAct((x: string) => api.del(`/media/${x}`), { done: "Deleted", refresh, then: () => { setSure(false); setId(null); } });
  const cap = useAct((x: string) => api.post(`/media/${x}/caption`), { done: "Caption written", refresh });
  const cover = useAct((x: string) => api.patch(`/events/${event!.id}`, { coverMediaId: x }), { done: "Cover changed", refresh: [...refresh, ["events"]] });
  const canGet = downloadVia || !event || event.caps.includes("download"), manage = event?.caps.includes("manage"), is = m && (liked[m.id] ?? m.favorite);
  return (
    <D.Root open={!!m} onOpenChange={(o) => { if (!o) { setId(null); setInfo(false); } }}><D.Portal><D.Overlay className="fixed inset-0 z-50 bg-black/95" />
      <D.Content aria-describedby={undefined} data-theme="dark" className="fixed inset-0 z-50 flex flex-col text-white focus:outline-none" onKeyDown={(e) => { if (e.key === "ArrowLeft") go(-1); if (e.key === "ArrowRight") go(1); }}>
        {m && <>
          <D.Title className="sr-only">{m.caption || m.filename}</D.Title>
          <div className="relative min-h-0 flex-1 overflow-hidden">
            <AnimatePresence mode="popLayout" initial={false}><motion.div key={m.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }} drag={m.kind === "IMAGE" ? "x" : false} dragConstraints={{ left: 0, right: 0 }} dragElastic={0.4} onDragEnd={(_, d) => { if (d.offset.x > 90) go(-1); else if (d.offset.x < -90) go(1); }} className="absolute inset-0 grid place-items-center p-2 pt-16 sm:p-6 sm:pt-20">
              {m.kind === "VIDEO" ? <video ref={film} src={m.previewUrl ?? undefined} poster={m.thumbUrl ?? undefined} controls playsInline className="max-h-full max-w-full rounded-photo" /> : <img src={m.previewUrl ?? m.thumbUrl ?? ""} alt={m.caption || `Photo by ${m.uploadedBy}`} draggable={false} className="max-h-full max-w-full rounded-photo object-contain" style={{ background: m.color }} />}
            </motion.div></AnimatePresence>
            <div className="absolute inset-x-0 top-0 flex items-center gap-3 p-3 sm:p-5"><p className="glass-deep min-w-0 truncate rounded-full px-4 py-2.5 leading-none">{m.uploadedBy}, {day(m.capturedAt)}</p><D.Close asChild><Button size="icon" className="glass-deep ml-auto" aria-label="Close"><X /></Button></D.Close></div>
            {i > 0 && <Button size="icon" aria-label="Previous" onClick={() => go(-1)} className="glass-deep absolute left-4 top-1/2 max-sm:hidden"><ChevronLeft /></Button>}{i < items.length - 1 && <Button size="icon" aria-label="Next" onClick={() => go(1)} className="glass-deep absolute right-4 top-1/2 max-sm:hidden"><ChevronRight /></Button>}
          </div>
          {m.kind === "VIDEO" && !!hl.data?.highlights?.length && <div className="no-bar flex items-center gap-2 overflow-x-auto px-4 pb-3 sm:justify-center"><span className="shrink-0">Jump to</span>{hl.data.highlights.map((h) => <button key={h.start} onClick={() => { const v = film.current; if (v) { v.currentTime = h.start; void v.play().catch(() => {}); } }} className="glass-deep h-11 shrink-0 rounded-full px-4 leading-none">{secs(h.start)} {h.why.toLowerCase()}</button>)}</div>}
          {m.caption && <p className="px-5 pb-2 text-center text-lg">{m.caption}</p>}
          <div className="glass-deep mx-auto mb-[calc(1rem+env(safe-area-inset-bottom))] flex items-center gap-1 rounded-full p-1.5">
            {!readOnly && <Button variant="ghost" size="icon" aria-label={is ? "Remove from favourites" : "Add to favourites"} aria-pressed={is} onClick={() => { setLiked((l) => ({ ...l, [m.id]: !is })); fav.mutate({ ...m, favorite: !!is }); }}><Heart className={cn(is && "fill-magenta text-magenta")} /></Button>}
            {canGet && <Button variant="cta" size="sm" className="h-11" busy={get.isPending} onClick={() => get.mutate(m.id)}><Download />Original, {bytes(m.bytes)}</Button>}
            {!readOnly && event?.caps.includes("download") && <Button variant="ghost" size="icon" aria-label="Share" onClick={() => setShare(true)}><Share2 /></Button>}
            {!readOnly && <Menu trigger={<Button variant="ghost" size="icon" aria-label="More"><Ellipsis /></Button>}>
              {me && <MenuItem onSelect={() => setSave(true)}><FolderPlus />Add to a collection</MenuItem>}<MenuItem onSelect={() => setInfo(true)}><Info />Details</MenuItem>
              {event?.caps.includes("team") && m.kind === "IMAGE" && <MenuItem onSelect={() => cap.mutate(m.id)}><Sparkles />Write a caption with AI</MenuItem>}
              {manage && m.kind === "IMAGE" && m.moderation === "APPROVED" && <MenuItem onSelect={() => cover.mutate(m.id)}><Images />Use as event cover</MenuItem>}
              <MenuItem onSelect={() => report.mutate(m.id)}><Flag />Report</MenuItem>{manage && <MenuItem className="text-pop" onSelect={() => setSure(true)}><Trash2 />Delete</MenuItem>}</Menu>}
          </div>
          {event && <ShareModal open={share} onOpenChange={setShare} eventId={event.id} ids={[m.id]} />}<CollectModal open={save} onOpenChange={setSave} ids={[m.id]} />
          <Modal open={info} onOpenChange={setInfo} title="Details"><Details id={m.id} m={m} /></Modal>
          <Modal open={sure} onOpenChange={setSure} title="Delete this for good?" description="The original and every copy will be removed. This can’t be undone."><div className="flex justify-end gap-3"><Button onClick={() => setSure(false)}>Keep it</Button><Button variant="danger" busy={del.isPending} onClick={() => del.mutate(m.id)}>Delete</Button></div></Modal>
        </>}
      </D.Content></D.Portal></D.Root>
  );
}
function Details({ id, m }: { id: string; m: MediaDTO }) {
  const { data } = useQuery({ queryKey: ["media-one", id], queryFn: () => api.get(`/media/${id}`) }), x = data?.exif;
  const rows: [string, ReactNode][] = [["File", m.filename], ["Size", `${m.width} × ${m.height}, ${bytes(m.bytes)}`], ["Taken", new Date(m.capturedAt).toLocaleString("en-IN")], ["By", m.uploadedBy], ...(x?.Model ? [["Camera", [x.Make, x.Model].filter(Boolean).join(" ")] as [string, ReactNode]] : []), ...(x?.FNumber ? [["Exposure", `f/${x.FNumber}, ${x.ExposureTime < 1 ? `1/${Math.round(1 / x.ExposureTime)}` : x.ExposureTime} s, ISO ${x.ISO}`] as [string, ReactNode]] : []), ...(m.quality ? [["Quality score", `${m.quality.score} of 100`] as [string, ReactNode]] : [])];
  return <dl className="divide-y divide-line">{rows.map(([k, v]) => <div key={k} className="flex justify-between gap-6 py-3"><dt className="text-soft">{k}</dt><dd className="min-w-0 break-words text-right">{v}</dd></div>)}</dl>;
}
export function ShareModal({ open, onOpenChange, eventId, ids }: { open: boolean; onOpenChange(v: boolean): void; eventId: string; ids: string[] }) {
  const [hours, setHours] = useState("72"), [dl, setDl] = useState(true), [url, setUrl] = useState("");
  const make = useAct(() => api.post<{ url: string }>(`/events/${eventId}/shares`, { mediaIds: ids, hours: +hours, allowDownload: dl }), { then: (r) => setUrl(r.url), refresh: [["shares"]] });
  useEffect(() => { if (!open) setUrl(""); }, [open]);
  return <Modal open={open} onOpenChange={onOpenChange} title={`Share ${count(ids.length, "photo")}`} description="Anyone with the link can see only these, until it expires.">
    {url ? <div className="grid justify-items-center gap-5"><QrArt value={url} className="w-52 rounded-2xl" /><div className="flex w-full gap-2"><Input readOnly value={url} aria-label="Share link" onFocus={(e) => e.target.select()} /><Button variant="cta" onClick={async () => ((await copy(url)) ? toast.success("Link copied") : toast.error("Select the link and copy it"))}><Copy />Copy</Button></div></div>
      : <div className="grid gap-4"><Field label="Link works for">{(id) => <Select id={id} value={hours} onChange={(e) => setHours(e.target.value)}><option value="24">1 day</option><option value="72">3 days</option><option value="168">1 week</option><option value="720">30 days</option></Select>}</Field><Toggle label="Allow downloads" checked={dl} onChange={setDl} /><Button variant="cta" busy={make.isPending} onClick={() => make.mutate()}>Create link</Button></div>}
  </Modal>;
}
export function CollectModal({ open, onOpenChange, ids }: { open: boolean; onOpenChange(v: boolean): void; ids: string[] }) {
  const { data } = useQuery({ queryKey: ["collections"], queryFn: () => api.get<{ id: string; name: string; count: number }[]>("/collections"), enabled: open }), [name, setName] = useState("");
  const add = useAct((id: string) => api.patch(`/collections/${id}`, { add: ids }), { done: "Added to your collection", refresh: [["collections"], ["collection"]], then: () => onOpenChange(false) });
  const create = useAct(async () => { const c = await api.post<{ id: string }>("/collections", { name }); await api.patch(`/collections/${c.id}`, { add: ids }); }, { done: "Collection created", refresh: [["collections"]], then: () => { setName(""); onOpenChange(false); } });
  return <Modal open={open} onOpenChange={onOpenChange} title="Add to a collection"><div className="grid gap-2">{data?.map((c) => <button key={c.id} onClick={() => add.mutate(c.id)} className="flex min-h-13 items-center justify-between rounded-2xl border border-line px-4 text-left hover:bg-ink/5"><span className="font-medium">{c.name}</span><span className="text-soft">{count(c.count, "photo")}</span></button>)}
    <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); create.mutate(); }}><Input aria-label="New collection name" placeholder="New collection" value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} /><Button type="submit" variant="cta" busy={create.isPending}>Create</Button></form></div></Modal>;
}
export function ZipModal({ open, onOpenChange, event, album, ids }: { open: boolean; onOpenChange(v: boolean): void; event: EventDTO; album?: string; ids?: string[] }) {
  const qs = new URLSearchParams({ ...(album ? { album } : {}), ...(ids?.length ? { ids: ids.join(",") } : {}) }).toString(), path = `/events/${event.id}/zip`, name = event.albums.find((a) => a.id === album)?.name;
  const q = useQuery({ queryKey: ["zip", event.id, qs], queryFn: () => api.get<{ files: number; bytes: number }>(`${path}/info?${qs}`), enabled: open, staleTime: 0 }), go = useAct(() => downloadFile(`${path}?${qs}`), { done: "Download started", then: () => onOpenChange(false) });
  return <Modal open={open} onOpenChange={onOpenChange} title={ids?.length ? `Download ${count(ids.length, "file")}` : name ? `Download ${name}` : "Download everything"} description="One ZIP with the originals, sorted into album folders."><div className="grid gap-5">{q.error ? <p role="alert" className="text-pop">{q.error.message}</p> : <p className="display text-4xl" aria-live="polite">{q.data ? (q.data.files ? `${count(q.data.files, "file")}, ${bytes(q.data.bytes)}` : "Nothing to download") : "Counting"}</p>}{(q.data?.bytes ?? 0) > 1e9 && <p className="text-soft">That’s large. Use Wi-Fi and keep this page open. A ZIP can’t resume if the connection drops, so one album at a time is safer.</p>}<Button variant="cta" disabled={!q.data?.files} busy={go.isPending} onClick={() => go.mutate()}><Download />Download ZIP</Button></div></Modal>;
}
