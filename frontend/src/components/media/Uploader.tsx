import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, CloudUpload, Pause, Play, RotateCw, Trash2 } from "lucide-react";
import { ACCEPT, type EventDTO, type MediaDTO } from "@palzoo/shared";
import { api } from "@/lib/api";
import { bytes, cn, count, when } from "@/lib/utils";
import { useUploads } from "@/stores/uploads";
import { Bar, Button, Field, Panel, Select, Tag } from "@/components/ui";
import { Bloom } from "@/components/brand";
export function Uploader({ event }: { event: EventDTO }) {
  const all = useUploads(), items = all.items.filter((i) => i.eventId === event.id), [album, setAlbum] = useState(""), [over, setOver] = useState(false), input = useRef<HTMLInputElement>(null), qc = useQueryClient();
  const busy = items.some((i) => i.state === "sending" || i.state === "queued"), done = items.filter((i) => i.state === "done").length;
  const past = useQuery({ queryKey: ["uploads", event.id], queryFn: () => api.get<(MediaDTO & { failure?: string })[]>(`/events/${event.id}/uploads`), refetchInterval: (q) => (q.state.data?.some((m) => m.status === "PROCESSING") ? 2500 : false) });
  useEffect(() => { if (done) { void qc.invalidateQueries({ queryKey: ["uploads", event.id] }); void qc.invalidateQueries({ queryKey: ["event", event.id] }); void qc.invalidateQueries({ queryKey: ["media", event.id] }); } }, [done, event.id, qc]);
  useEffect(() => { if (!busy) return; const f = (e: BeforeUnloadEvent) => e.preventDefault(); addEventListener("beforeunload", f); return () => removeEventListener("beforeunload", f); }, [busy]);
  const add = (f: FileList | null) => { if (f?.length) all.add(event.id, [...f], album || null); };
  return (
    <div className="grid gap-5">
      {event.albums.length > 0 && <Field label="Add to album">{(id) => <Select id={id} value={album} onChange={(e) => setAlbum(e.target.value)} className="sm:max-w-sm"><option value="">No album</option>{event.albums.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Select>}</Field>}
      <div onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); add(e.dataTransfer.files); }} className={cn("relative grid min-h-72 place-items-center overflow-hidden rounded-panel border-2 border-dashed p-8 text-center transition-colors", over ? "border-yellow bg-purple/40" : "border-ink/25 bg-purple/15")}>
        <Bloom className="absolute left-1/2 top-1/2 w-[46rem] max-w-none -translate-x-1/2 -translate-y-1/2 opacity-25" />
        <div className="relative"><CloudUpload className="mx-auto size-12" /><h3 className="mt-3 text-2xl"><span className="max-sm:hidden">Drop photos and videos here</span><span className="sm:hidden">Add photos and videos</span></h3><p className="mt-2 text-soft light:text-ink/80">JPEG, PNG, WebP, HEIC, MP4 or MOV. Uploaded at full quality.</p><Button variant="cta" className="mt-6" onClick={() => input.current?.click()}>Choose files</Button><input ref={input} type="file" multiple accept={ACCEPT} className="sr-only" tabIndex={-1} aria-label="Choose files" onChange={(e) => { add(e.target.files); e.target.value = ""; }} /></div>
      </div>
      {items.length > 0 && <Panel className="grid gap-1"><div className="mb-2 flex items-center justify-between"><h3 className="text-xl" aria-live="polite">{done === items.length ? `${count(done, "file")} uploaded` : `${done} of ${items.length} uploaded`}</h3>{done > 0 && <Button size="sm" variant="ghost" onClick={all.clearDone}>Clear finished</Button>}</div>
        {items.slice(0, 60).map((i) => <div key={i.id} className="flex items-center gap-3 border-t border-line py-3"><div className="min-w-0 flex-1"><p className="truncate font-medium">{i.file.name}</p>{i.state === "done" ? <p className="text-soft">{i.pending ? "Sent. The organiser will approve it." : "Done"}</p> : i.error ? <p className="text-pop">{i.error}</p> : <div className="mt-1.5 flex items-center gap-3"><Bar value={i.sent / i.file.size} label={i.file.name} className="flex-1" /><span className="w-32 text-right text-soft tabular-nums">{i.state === "queued" ? "Waiting" : i.state === "paused" ? "Paused" : `${bytes(i.sent)} of ${bytes(i.file.size)}`}</span></div>}</div>
          {i.state === "done" ? <Check className="size-6 text-hint" aria-hidden /> : <>{i.state === "sending" && <Button size="icon" variant="ghost" aria-label={`Pause ${i.file.name}`} onClick={() => all.pause(i.id)}><Pause /></Button>}{i.state === "paused" && <Button size="icon" variant="ghost" aria-label={`Resume ${i.file.name}`} onClick={() => all.resume(i.id)}><Play /></Button>}{i.state === "failed" && <Button size="icon" variant="ghost" aria-label={`Retry ${i.file.name}`} onClick={() => all.resume(i.id)}><RotateCw /></Button>}<Button size="icon" variant="ghost" aria-label={`Remove ${i.file.name}`} onClick={() => all.cancel(i.id)}><Trash2 /></Button></>}</div>)}
        {items.length > 60 && <p className="border-t border-line pt-3 text-soft">and {items.length - 60} more</p>}</Panel>}
      {!!past.data?.length && <div><h3 className="mb-3 text-xl">Your uploads</h3><ul className="divide-y divide-line">{past.data.map((m) => <li key={m.id} className="flex items-center gap-4 py-2.5"><span className="size-14 shrink-0 overflow-hidden rounded-photo" style={{ background: m.color }}>{m.thumbUrl && <img src={m.thumbUrl} alt="" className="size-full object-cover" loading="lazy" />}</span><div className="min-w-0 flex-1"><p className="truncate">{m.filename}</p><p className={cn("text-soft", m.status === "FAILED" && "text-pop")}>{m.status === "FAILED" ? m.failure : `${bytes(m.bytes)}, taken ${when(m.capturedAt)}`}</p></div><Tag tone={m.status === "FAILED" ? "bad" : m.status === "PROCESSING" ? "plain" : m.moderation === "APPROVED" ? "good" : m.moderation === "PENDING" ? "warn" : "bad"}>{m.status === "FAILED" ? "Failed" : m.status === "PROCESSING" ? "Preparing" : { APPROVED: "Live", PENDING: "Waiting", REJECTED: "Not approved" }[m.moderation]}</Tag></li>)}</ul></div>}
    </div>
  );
}
