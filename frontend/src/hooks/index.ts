import { useEffect, useRef, useState } from "react";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type InfiniteData } from "@tanstack/react-query";
import { io, type Socket } from "socket.io-client";
import { toast } from "sonner";
import type { EventDTO, MediaDTO, Page, UserDTO } from "@palzoo/shared";
import { api } from "@/lib/api";
export const useMe = () => useQuery({ queryKey: ["me"], queryFn: async () => (await api.get<UserDTO | null>("/users/me")) ?? ((await api.refresh()) ? api.get<UserDTO | null>("/users/me") : null), staleTime: 5 * 60e3 });
export const useEvent = (id: string) => useQuery({ queryKey: ["event", id], queryFn: () => api.get<EventDTO>(`/events/${id}`) });
export function useGallery(id: string, params: Record<string, string>) {
  const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString();
  return useInfiniteQuery({ queryKey: ["media", id, qs], initialPageParam: "", queryFn: ({ pageParam }) => api.get<Page<MediaDTO>>(`/events/${id}/media?${qs}${pageParam ? `&cursor=${pageParam}` : ""}`), getNextPageParam: (l) => l.nextCursor });
}
/** Mutation with a toast on both outcomes and the listed queries refreshed. */
export function useAct<A = void, R = unknown>(fn: (a: A) => Promise<R>, o: { done?: string | ((r: R) => string); refresh?: unknown[][]; then?: (r: R, a: A) => void } = {}) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: (r, a) => { for (const k of o.refresh ?? []) void qc.invalidateQueries({ queryKey: k }); if (o.done) toast.success(typeof o.done === "string" ? o.done : o.done(r)); o.then?.(r, a); }, onError: (e) => toast.error(e.message) });
}
export function useFavorite() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (m: MediaDTO) => (m.favorite ? api.del(`/media/${m.id}/favorite`) : api.post(`/media/${m.id}/favorite`)),
    onMutate: (m) => { const flip = (x: MediaDTO) => (x.id === m.id ? { ...x, favorite: !m.favorite } : x); qc.setQueriesData<InfiniteData<Page<MediaDTO>>>({ queryKey: ["media", m.eventId] }, (d) => d && { ...d, pages: d.pages.map((p) => ({ ...p, items: p.items.map(flip) })) }); },
    onError: (e, m) => { toast.error(e.message); void qc.invalidateQueries({ queryKey: ["media", m.eventId] }); }, onSettled: () => void qc.invalidateQueries({ queryKey: ["memories"] }),
  });
}
let socket: Socket | null = null;
export function useLive(eventId: string | null, on: Record<string, (p: any) => void>) {
  const ref = useRef(on); ref.current = on; const [up, setUp] = useState(false);
  useEffect(() => {
    socket ??= io({ path: "/api/socket.io", withCredentials: true });
    const s = socket, join = () => { setUp(true); if (eventId) s.emit("join", eventId); }, off = () => setUp(false), hs = Object.keys(ref.current).map((k) => [k, (p: any) => ref.current[k]?.(p)] as const);
    s.on("connect", join); s.on("disconnect", off); hs.forEach(([k, f]) => s.on(k, f)); if (s.connected) join();
    return () => { s.off("connect", join); s.off("disconnect", off); hs.forEach(([k, f]) => s.off(k, f)); };
  }, [eventId]);
  return up;
}
export const dropSocket = () => { socket?.disconnect(); socket = null; };
export function useTitle(t: string) { useEffect(() => { document.title = t ? `${t} | PALZOO` : "PALZOO: every moment, one place"; }, [t]); }
