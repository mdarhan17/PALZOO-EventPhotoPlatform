import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, Check, Images, ScanFace, Upload } from "lucide-react";
import { SCENES } from "@palzoo/shared";
import { Bar } from "@/components/ui";
import { Face, Scene } from "@/components/brand";
type View = "home" | "gallery" | "upload" | "find";
/** A working miniature of the guest portal. Sample content only. */
export function Phone() {
  const [v, setV] = useState<View>("home");
  const act = (to: View, Icon: typeof Images, label: string, cls: string) => <button onClick={() => setV(to)} className={`flex w-full items-center gap-3 rounded-[20px] p-4 text-left font-medium leading-tight ${cls}`}><Icon className="size-6 shrink-0" />{label}</button>;
  const tara = SCENES.filter((s) => s.cast.includes("tara"));
  return (
    <div className="relative mx-auto aspect-[9/18.5] w-[min(21rem,82vw)] rounded-[52px] border border-white/30 bg-black p-2.5 text-white shadow-[0_60px_120px_-40px_rgb(112_40_232/.9),inset_0_0_0_2px_rgb(255_255_255/.12)]" data-theme="dark">
      <div className="relative h-full overflow-hidden rounded-[42px] bg-[#120a26]">
        <Scene kind="mandap" className="absolute inset-0 h-full" /><div className="absolute inset-0 bg-gradient-to-t from-black via-black/45 to-black/10" />
        <AnimatePresence mode="wait" initial={false}>
          {v === "home" ? (
            <motion.div key="home" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }} className="absolute inset-x-0 bottom-0 grid gap-2.5 p-4 pb-7">
              <h3 className="text-[2rem] leading-none">Tara &amp; Kabir</h3><p className="mb-2 text-white/80">20 December, Bekal</p>
              {act("gallery", Images, "View the gallery", "glass")}{act("upload", Upload, "Add photos and videos", "glass")}{act("find", ScanFace, "Find photos of me", "bg-yellow text-black")}
            </motion.div>
          ) : (
            <motion.div key={v} initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 40, opacity: 0 }} transition={{ duration: 0.22 }} className="absolute inset-0 flex flex-col bg-[#0d0819]/90 p-4 pt-11 backdrop-blur-xl">
              <button onClick={() => setV("home")} className="mb-3 flex h-10 w-fit items-center gap-2 rounded-full pr-3"><ArrowLeft className="size-5" />{{ gallery: "Gallery", upload: "Add yours", find: "Photos of you", home: "" }[v]}</button>
              {v === "gallery" && <div className="columns-2 gap-1.5 [&>*]:mb-1.5">{SCENES.slice(0, 7).map((s) => <Scene key={s.kind} kind={s.kind} className="rounded-lg" />)}</div>}
              {v === "find" && <><div className="glass mb-3 flex items-center gap-3 rounded-3xl p-3"><Face who="tara" className="size-12" /><p className="leading-snug">{tara.length} likely photos.<br /><span className="text-white/70">Only you can see this list.</span></p></div><div className="columns-2 gap-1.5 [&>*]:mb-1.5">{tara.map((s) => <Scene key={s.kind} kind={s.kind} className="rounded-lg" />)}</div></>}
              {v === "upload" && <div className="grid gap-3">{([["sparkler", "IMG_2041.heic", 1], ["dance", "baraat.mov", 0.62], ["cake", "IMG_2050.jpg", 0.2]] as const).map(([k, n, p]) => <div key={n} className="glass flex items-center gap-3 rounded-3xl p-2.5"><Scene kind={k} className="size-14 shrink-0 rounded-xl [&>svg]:object-cover" /><div className="min-w-0 flex-1"><p className="truncate">{n}</p>{p === 1 ? <p className="flex items-center gap-1 text-cyan"><Check className="size-4" />Sent</p> : <Bar value={p} className="mt-2" />}</div></div>)}<p className="text-white/70">Full quality. The organiser approves guest photos before they appear.</p></div>}
            </motion.div>)}
        </AnimatePresence>
        <div className="absolute left-1/2 top-3 h-6 w-24 -translate-x-1/2 rounded-full bg-black" />
      </div>
    </div>
  );
}
