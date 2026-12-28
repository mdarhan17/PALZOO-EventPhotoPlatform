import { useState } from "react";
import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { GUESTS, SCENES, type Guest } from "@palzoo/shared";
import { Bloom, Face, Scene } from "@/components/brand";
import { Button } from "@/components/ui";
import { cn } from "@/lib/utils";

const COLS = [[0, 4, 7], [2, 1, 5], [3, 6, 8]];
export function Hero() {
  const [who, setWho] = useState<Guest | null>(null);
  const hits = SCENES.filter((s) => who && s.cast.includes(who)).length, name = GUESTS.find((g) => g.id === who)?.name;
  return (
    <section id="top" className="relative overflow-hidden pt-28 lg:min-h-[100svh] lg:pt-0">
      <div className="absolute inset-0 -z-10 bg-[radial-gradient(90%_70%_at_78%_38%,rgb(112_40_232/.62),transparent_70%),radial-gradient(50%_46%_at_96%_84%,rgb(255_45_149/.42),transparent_70%)] light:opacity-45" />
      <Bloom className="absolute -right-[38%] -top-[6%] -z-10 w-[130%] opacity-55 sm:-right-[22%] sm:w-[95%] lg:-right-[20%] lg:-top-[24%] lg:w-[88%] lg:opacity-60 light:opacity-40" />
      <div className="wrap grid gap-10 lg:min-h-[100svh] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.02fr)] lg:items-center lg:gap-8">
        <div className="relative z-10 lg:pb-10 lg:pt-28">
          <h1 className="text-[clamp(3.5rem,8.3vw,8.25rem)]" style={{ fontStretch: "122%", fontWeight: 800, lineHeight: 0.88 }}>Every moment. One place.</h1>
          <p className="mt-7 max-w-[34rem] text-[1.2rem] leading-relaxed text-soft light:text-ink/80">Guests scan one QR code to see the event’s photos, add their own, and find every picture they’re in. Photographers deliver originals. Nobody installs an app.</p>
          <div className="mt-8 flex flex-wrap gap-3"><Button asChild variant="cta" size="lg"><Link to="/register">Create your first event</Link></Button><Button asChild size="lg"><a href="#scan">See what guests see</a></Button></div>
        </div>
        <div className="relative -mx-5 pb-16 lg:mx-0 lg:-mr-[max(0px,calc((100vw-1240px)/2-2rem))] lg:h-[100svh] lg:pb-0">
          <div className="flex gap-2.5 px-5 sm:gap-4 lg:absolute lg:inset-0 lg:px-0">
            {COLS.map((col, c) => (
              <div key={c} className={cn("flex min-w-0 flex-1 flex-col gap-2.5 sm:gap-4", ["lg:-mt-6", "mt-8 lg:-mt-28", "lg:mt-10"][c])}>
                {col.map((i) => { const s = SCENES[i]!, hit = !who || s.cast.includes(who); return (
                  <motion.div key={s.kind} animate={{ opacity: hit ? 1 : 0.13, scale: hit ? 1 : 0.9 }} transition={{ type: "spring", stiffness: 220, damping: 26 }} className={cn("rounded-photo shadow-[0_30px_60px_-30px_#000]", who && hit && "ring-[3px] ring-yellow ring-offset-[3px] ring-offset-ground")}>
                    <Scene kind={s.kind} className="rounded-photo" />
                  </motion.div>); })}
              </div>))}
          </div>
          <div className="glass-deep sticky bottom-4 z-20 mx-auto -mt-20 w-fit max-w-[calc(100%-2rem)] rounded-panel p-4 sm:p-5 lg:absolute lg:bottom-10 lg:left-[-5rem] lg:mx-0 lg:mt-0">
            <p className="mb-3 font-medium" aria-live="polite">{who ? `${name} is in ${hits} of ${SCENES.length} photos` : "Tap a guest to find their photos"}</p>
            <div className="flex gap-2 sm:gap-3" role="group" aria-label="Guests">
              {GUESTS.map((g) => <button key={g.id} aria-pressed={who === g.id} onClick={() => setWho(who === g.id ? null : g.id)} className="group grid justify-items-center gap-1.5 text-[.95rem] leading-none"><Face who={g.id} className={cn("size-13 border-[3px] transition-[border-color,transform] sm:size-16", who === g.id ? "border-yellow" : "border-white/30 group-hover:border-white")} />{g.name}</button>)}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
