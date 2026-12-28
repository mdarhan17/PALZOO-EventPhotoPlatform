import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, FolderPlus, Search, Send, Share2, SquareCheckBig, X } from "lucide-react";
import type { EventDTO, MediaDTO } from "@palzoo/shared";
import { api } from "@/lib/api";
import { count } from "@/lib/utils";
import { useAct, useGallery, useLive, useMe } from "@/hooks";
import { Button, Chips, Empty, Failed, Input, Skeletons } from "@/components/ui";
import { CollectModal, MediaGrid, ShareModal, ZipModal } from ".";
import { useQueryClient } from "@tanstack/react-query";

export function Gallery({ event, onUpload }: { event: EventDTO; onUpload?: () => void }) {
  const [album, setAlbum] = useState(""), [view, setView] = useState<"" | "IMAGE" | "VIDEO" | "favorites" | "best">(""), [from, setFrom] = useState(""), [text, setText] = useState(""), [query, setQuery] = useState("");
  const [sel, setSel] = useState<Set<string> | null>(null), [share, setShare] = useState(false), [save, setSave] = useState(false), [zip, setZip] = useState<"" | "view" | "picked">(""), { data: me } = useMe(), qc = useQueryClient();
  const q = useGallery(event.id, { album, type: view === "IMAGE" || view === "VIDEO" ? view : "", favorites: view === "favorites" ? "1" : "", best: view === "best" ? "1" : "", from: from ? `${from}T00:00:00` : "", to: from ? `${from}T23:59:59` : "" });
  const { data: ai } = useQuery({ queryKey: ["ai"], queryFn: () => api.get<{ search: boolean }>("/ai/status"), staleTime: 6e5 });
  const s = useQuery({ queryKey: ["search", event.id, query], enabled: !!query, queryFn: () => api.get<{ items: MediaDTO[] }>(`/events/${event.id}/search?q=${encodeURIComponent(query)}`), retry: false });
  useLive(event.id, { "media:live": () => void qc.invalidateQueries({ queryKey: ["media", event.id] }), "media:ready": () => void qc.invalidateQueries({ queryKey: ["media", event.id] }) });
  const submit = useAct((ids: string[]) => api.post<{ submitted: number }>(`/events/${event.id}/approvals`, { mediaIds: ids }), { done: (r) => `Sent ${count(r.submitted, "photo")} for client review`, refresh: [["approvals", event.id]], then: () => setSel(null) });
  const items = query ? (s.data?.items ?? []) : (q.data?.pages.flatMap((p) => p.items) ?? []), ids = [...(sel ?? [])], team = event.caps.includes("team");
  return (
    <div className="grid gap-5">
      {ai?.search && <form role="search" className="g-ice rounded-full p-[2px]" onSubmit={(e) => { e.preventDefault(); setQuery(text.trim()); }}><div className="flex items-center gap-2 rounded-full bg-ground/90 pl-5 pr-1.5 backdrop-blur"><Search className="size-5 text-hint" /><input value={text} onChange={(e) => { setText(e.target.value); if (!e.target.value) setQuery(""); }} aria-label="Describe a photo" placeholder="Describe a photo, like “friends laughing near the stage”" className="h-14 min-w-0 flex-1 bg-transparent outline-none placeholder:text-soft" /><Button type="submit" variant="cta" size="sm" className="h-11">Search</Button></div></form>}
      <div className="grid gap-2">
        {event.albums.length > 1 && <Chips label="Album" value={album} onChange={setAlbum} options={[{ value: "", label: "All albums" }, ...event.albums.map((a) => ({ value: a.id, label: `${a.name} ${a.count || ""}` }))]} />}
        <div className="flex flex-wrap items-center gap-2"><Chips label="Show" value={view} onChange={setView} options={[{ value: "", label: "Everything" }, { value: "IMAGE", label: "Photos" }, { value: "VIDEO", label: "Videos" }, { value: "favorites", label: "Favourites" }, ...(team ? [{ value: "best" as const, label: "Sharpest" }] : [])]} />
          <Input type="date" aria-label="Taken on" value={from} onChange={(e) => setFrom(e.target.value)} className="h-11 w-auto rounded-full" />
          {items.length > 0 && event.caps.includes("download") && !query && <Button size="sm" className="ml-auto h-11" aria-label={album ? "Download album" : "Download all"} onClick={() => setZip("view")}><Download /><span className="max-sm:hidden">{album ? "Download album" : "Download all"}</span></Button>}{items.length > 0 && <Button size="sm" className="h-11" onClick={() => setSel(sel ? null : new Set())}>{sel ? <><X />Cancel</> : <><SquareCheckBig /><span className="max-[22rem]:hidden">Select</span></>}</Button>}</div>
      </div>
      {q.isPending || (query && s.isPending) ? <Skeletons /> : q.error || s.error ? <Failed error={(s.error ?? q.error)!} retry={() => void q.refetch()} /> : !items.length ? <Empty title={query ? "Nothing matches that description" : view || album || from ? "Nothing here with these filters" : "The first photo is still to come"} action={!query && !view && !album && !from && onUpload && <Button variant="cta" onClick={onUpload}>Add photos</Button>}>{!query && !view && !album && !from ? "Photos appear here as soon as they’re added and approved." : "Try a different album, date or description."}</Empty>
        : <MediaGrid items={items} event={event} more={() => { if (!q.isFetchingNextPage) void q.fetchNextPage(); }} hasMore={!query && q.hasNextPage} loading={q.isFetchingNextPage} selected={sel ?? undefined} onSelect={sel ? (id) => setSel((x) => { const n = new Set(x); n.has(id) ? n.delete(id) : n.add(id); return n; }) : undefined} />}
      {sel && <div className="glass-deep fixed inset-x-4 bottom-[calc(6.25rem+env(safe-area-inset-bottom))] z-40 mx-auto flex w-fit max-w-full items-center gap-1.5 rounded-full p-2 pl-5 lg:bottom-8"><span className="mr-2 whitespace-nowrap font-medium" aria-live="polite">{ids.length} picked</span>
        {event.caps.includes("download") && <Button size="sm" variant="cta" disabled={!ids.length} onClick={() => setShare(true)}><Share2 />Share</Button>}{event.caps.includes("download") && <Button size="sm" variant="ghost" disabled={!ids.length || ids.length > 200} onClick={() => setZip("picked")} aria-label="Download as ZIP"><Download /></Button>}{me && <Button size="sm" variant="ghost" disabled={!ids.length} onClick={() => setSave(true)} aria-label="Add to a collection"><FolderPlus /><span className="max-sm:hidden">Collect</span></Button>}{team && <Button size="sm" variant="ghost" busy={submit.isPending} disabled={!ids.length} onClick={() => submit.mutate(ids)} aria-label="Send for client review"><Send /><span className="max-sm:hidden">Client review</span></Button>}</div>}
      <ZipModal open={!!zip} onOpenChange={() => setZip("")} event={event} album={zip === "view" ? album : undefined} ids={zip === "picked" ? ids : undefined} />
      <ShareModal open={share} onOpenChange={setShare} eventId={event.id} ids={ids} /><CollectModal open={save} onOpenChange={setSave} ids={ids} />
    </div>
  );
}
