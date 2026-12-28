import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import * as A from "@radix-ui/react-accordion";
import { useInView, useReducedMotion } from "framer-motion";
import { Check, Plus, WifiOff } from "lucide-react";
import { PLANS, SCENES } from "@palzoo/shared";
import { Bloom, Face, Logo, Mark, Scene } from "@/components/brand";
import { Bar, Button } from "@/components/ui";
import { QrArt } from "@/components/QrArt";
import { bytes, cn } from "@/lib/utils";
import { Phone } from "./Phone";
const H2 = ({ children, className }: { children: string; className?: string }) => <h2 className={cn("text-[clamp(2.5rem,5.6vw,5rem)]", className)}>{children}</h2>;

export const Meaning = () => (
  <section className="relative overflow-hidden py-20 lg:py-28"><div className="wrap grid items-center gap-6 lg:grid-cols-[1.1fr_1fr]">
    <div lang="hi" aria-hidden className="g-party select-none bg-clip-text pb-[.1em] text-center font-deva text-[clamp(13rem,37vw,33rem)] font-extrabold leading-[.98] text-transparent lg:text-left">पल</div>
    <div className="max-w-xl"><h2 className="text-[clamp(2rem,3.6vw,3.25rem)]">Pal is Hindi for a moment</h2><p className="mt-6 text-xl leading-relaxed text-soft">A four-day wedding makes thousands of them. Today they end up in six WhatsApp groups, two hard drives and a cousin’s phone. PALZOO keeps them together, at full quality, with the people who were there.</p></div>
  </div></section>
);
export function Scan() {
  const [url, setUrl] = useState("PALZOO. Every moment. One place."); useEffect(() => { if (!import.meta.env.VITE_PREVIEW) setUrl(location.origin); }, []);
  return (
    <section id="scan" className="relative scroll-mt-20 overflow-hidden py-20 lg:py-28"><div className="g-dusk absolute inset-x-0 bottom-0 top-1/4 -z-10 opacity-70 light:hidden" />
      <div className="wrap grid items-center gap-16 lg:grid-cols-[1fr_auto_1fr]">
        <div><H2>Scan and you’re in</H2><p className="mt-6 max-w-md text-xl leading-relaxed text-ink/90">Three buttons: look, add, find yourself. It opens in the phone’s browser. Try it on this one.</p></div>
        <Phone />
        <div className="glass relative mx-auto max-w-sm rounded-panel p-6 lg:mb-[-6rem]"><QrArt value={url} className="w-full rounded-2xl" /><h3 className="mt-5 text-2xl">You stay in charge of the door</h3><ul className="mt-3 grid gap-2 text-ink/90">{["A code for the whole event, or for one album", "Add a password or an end date", "Replace a leaked code and everyone who used it is out"].map((t) => <li key={t} className="flex gap-2.5"><Check className="mt-1 size-4 shrink-0 text-hint" />{t}</li>)}</ul></div>
      </div></section>
  );
}
export const Steps = () => (
  <section id="how" className="scroll-mt-20 py-20 lg:py-28"><div className="wrap"><H2 className="max-w-3xl">From the first shot to the final album</H2>
    <ol className="mt-14 grid gap-x-8 gap-y-14 lg:grid-cols-3">{([["Set up the event", "Name it, add albums like Haldi or Reception, and print the QR poster we make for you.", "haldi"], ["Everyone adds photos", "Your photographer uploads from the camera card. Guests upload from their phones.", "stage"], ["People find themselves", "Each guest gets their own photos and downloads the originals. You get a finished gallery.", "sparkler"]] as const).map(([t, d, k], i) => (
      <li key={t} className={["", "lg:mt-20", "lg:mt-40"][i]}><Scene kind={k} className={cn("rounded-photo", ["aspect-[4/3]", "aspect-[4/3]", "aspect-[4/3]"][i])} seed={i + 2} /><h3 className="mt-6 text-[1.75rem]">{i + 1}. {t}</h3><p className="mt-2 max-w-sm text-lg text-soft">{d}</p></li>))}</ol></div></section>
);
export function FaceSearch() {
  const [on, setOn] = useState(false);
  return (
    <section id="faces" className="relative scroll-mt-20 overflow-hidden py-20 lg:py-28"><div className="wrap relative">
      <div className="relative overflow-hidden rounded-panel bg-black text-white" data-theme="dark"><div className="g-ice absolute inset-0 opacity-90" /><Bloom className="absolute -bottom-[60%] -left-[20%] w-[80%] opacity-40" />
        <div className="relative grid gap-10 p-6 sm:p-10 lg:grid-cols-[1.1fr_1fr] lg:p-16">
          <div><H2>One selfie finds the rest</H2><p className="mt-6 max-w-lg text-xl leading-relaxed">Guests who agree to face matching take a selfie and see likely photos of themselves, best match first. If one isn’t them, they say so and it’s gone.</p>
            <dl className="mt-10 grid gap-6 sm:grid-cols-2">{[["Off until you say so", "Organisers switch it on per event. Guests agree one by one."], ["Selfies aren’t kept", "Only an encrypted face template stays, and it expires."], ["Private to each guest", "Nobody can look up someone else’s matches. Not even the organiser."], ["Gone when you ask", "One button deletes your template, matches and consent."]].map(([t, d]) => <div key={t}><dt className="font-display text-xl font-bold leading-tight">{t}</dt><dd className="mt-1.5 text-white/90">{d}</dd></div>)}</dl></div>
          <div className="glass-deep self-center rounded-panel p-5 sm:p-7"><div className="flex items-center gap-4"><Face who="nani" className="size-20 border-4 border-white/40" /><div><h3 className="text-2xl">Find Nani</h3><p className="text-white/80">{on ? "3 likely photos in this sample" : "She has to agree first"}</p></div></div>
            <div className="mt-5 grid grid-cols-3 gap-2">{SCENES.filter((s) => s.cast.includes("nani")).map((s) => <div key={s.kind} className={cn("transition-[filter,opacity] duration-500", !on && "opacity-40 blur-md")}><Scene kind={s.kind} className="aspect-[3/4] rounded-photo" /></div>)}</div>
            <Button variant={on ? "glass" : "cta"} className="mt-5 w-full" onClick={() => setOn(!on)}>{on ? "Delete my face data" : "I agree, find my photos"}</Button></div>
        </div></div></div></section>
  );
}
/** Shows what actually happens when venue Wi-Fi drops: finished parts are kept and the rest continues. */
export function Photographers() {
  const ref = useRef(null), seen = useInView(ref, { amount: 0.4 }), still = useReducedMotion(), [t, setT] = useState(9);
  useEffect(() => { if (!seen || still) return; const i = setInterval(() => setT((x) => (x + 1) % 64), 170); return () => clearInterval(i); }, [seen, still]);
  const lost = t >= 22 && t < 36, parts = t < 22 ? t : t < 36 ? 22 : Math.min(40, t - 14), done = parts >= 40;
  return (
    <section id="photographers" className="scroll-mt-20 py-20 lg:py-28"><div className="wrap grid items-center gap-12 lg:grid-cols-[1fr_1.1fr]">
      <div ref={ref} className="glass order-2 rounded-panel p-5 sm:p-8 lg:order-1"><div className="flex items-center gap-4"><Scene kind="dance" className="size-20 shrink-0 rounded-photo" /><div className="min-w-0"><p className="truncate text-lg font-medium">baraat_final_4k.mov</p><p className="text-soft">{done ? "Uploaded. Original kept as is." : lost ? "Wi-Fi dropped" : `${parts * 8} of 320 MB`}</p></div>{lost && <WifiOff className="ml-auto size-7 text-pop" />}</div>
        <div className="mt-6 grid grid-cols-10 gap-1.5" aria-hidden>{Array.from({ length: 40 }, (_, i) => <span key={i} className={cn("h-7 rounded-md transition-colors", i < parts ? (lost ? "bg-violet/60" : "g-party") : "bg-ink/10")} />)}</div>
        <p className="mt-5 text-soft">{lost ? `${parts} pieces are safe. Waiting for the connection.` : t >= 36 && !done ? "Back online. Continuing from where it stopped." : "Files travel in 8 MB pieces, three at a time."}</p></div>
      <div className="order-1 lg:order-2"><H2>Built for bad venue Wi-Fi</H2><p className="mt-6 max-w-xl text-xl leading-relaxed text-soft">Drop the whole card. If the connection dies or the laptop sleeps, pick the same files and the upload continues.</p>
        <ul className="mt-8 grid gap-4 text-lg">{["Originals are stored once and never recompressed", "Blurred shots and near-duplicates are marked for you", "Clients approve edits or ask for changes, version by version", "Your name stays on every photo you deliver"].map((x) => <li key={x} className="flex gap-3"><Mark className="mt-1 size-5 shrink-0" />{x}</li>)}</ul></div>
    </div></section>
  );
}
export const Features = () => (
  <section id="features" className="scroll-mt-20 py-20 lg:py-28"><div className="wrap grid gap-12 lg:grid-cols-[.8fr_1.4fr]"><div className="lg:sticky lg:top-32 lg:self-start"><H2>Everything after the shutter</H2></div>
    <dl className="divide-y divide-line border-y border-line">{([["Galleries", "Albums, dates, favourites and a full-screen viewer that stays quick with thousands of photos.", "crowd"], ["Video", "Jump to the lively moments, or make a highlight reel and approve it before guests see it.", "match"], ["Live wall", "Approved photos appear on the venue screen as they arrive.", "stage"], ["Guestbook and requests", "Wishes in one place. “Did anyone get the cake?” in another.", "cake"], ["Memories vault", "Every event you’ve been to, on one private timeline. One selfie looks for you in all the events you choose.", "lunch"], ["Take it all home", "Download an album or the whole event as one ZIP of originals.", "sparkler"], ["Private links", "Share a handful of photos with a link that expires.", "haldi"], ["Numbers that matter", "Scans, uploads and downloads for each event, and who contributed.", "dance"]] as const).map(([t, d, k]) => (
      <div key={t} className="grid grid-cols-[1fr_auto] items-center gap-x-6 py-6 sm:grid-cols-[14rem_1fr_auto]"><dt className="col-start-1 font-display text-2xl font-bold leading-tight">{t}</dt><dd className="col-start-1 mt-1 text-lg text-soft sm:col-start-2 sm:mt-0">{d}</dd><Scene kind={k} className="col-start-2 row-span-2 row-start-1 h-20 w-24 rounded-photo sm:col-start-3 sm:row-span-1" seed={4} /></div>))}</dl></div></section>
);
export const Organisers = () => (
  <section className="relative overflow-hidden py-20 lg:py-28"><div className="wrap">
    <div className="relative"><div className="overflow-hidden rounded-panel border border-line bg-black"><Scene kind="stage" className="aspect-[4/5] sm:ml-auto sm:aspect-auto sm:h-[34rem] sm:w-[62%]" seed={7} /></div><div className="absolute inset-0 rounded-panel bg-gradient-to-t from-black via-black/60 to-transparent sm:bg-gradient-to-r sm:from-[38%] sm:via-black/10 sm:via-[60%]" />
      <div className="absolute inset-0 flex flex-col justify-end p-6 text-white sm:max-w-[48%] sm:justify-center sm:p-12"><H2>Put the room on the big screen</H2><p className="mt-5 text-xl leading-relaxed">Open the live wall on any laptop, go full screen, and guests watch their own photos arrive. Nothing shows until you approve it.</p></div></div>
    <div className="mt-12 grid gap-10 sm:grid-cols-3">{[["No more chasing", "One link replaces the “please send me the photos” month."], ["Many events, one studio", "Your team, photographers and clients each see only their part."], ["You decide what stays", "Set a closing date. Delete an event and its files go with it."]].map(([t, d]) => <div key={t}><h3 className="text-2xl">{t}</h3><p className="mt-2 text-lg text-soft">{d}</p></div>)}</div>
  </div></section>
);
export const Voices = () => (
  <section className="py-20 lg:py-28"><div className="wrap"><p className="mb-8 w-fit rounded-full bg-yellow px-4 py-1.5 font-medium text-black">Demo content. These people are invented; real reviews will go here.</p>
    <div className="grid gap-12 lg:grid-cols-[1.5fr_1fr]"><figure><blockquote className="display text-[clamp(1.9rem,3.8vw,3.4rem)] leading-[1.08]" style={{ fontWeight: 650 }}>“I found forty photos of my grandmother that I didn’t know anyone had taken.”</blockquote><figcaption className="mt-6 flex items-center gap-3 text-lg"><Face who="tara" className="size-14" />Tara, sample bride</figcaption></figure>
      <div className="grid content-end gap-10 lg:border-l lg:border-line lg:pl-10">{([["dev", "Dev, sample festival lead", "“We taped the poster to the gate and that was the whole briefing.”"], ["zoya", "Zoya, sample photographer", "“The upload carried on from the hotel. I didn’t start again.”"]] as const).map(([w, n, q]) => <figure key={w}><blockquote className="text-xl leading-snug">{q}</blockquote><figcaption className="mt-3 flex items-center gap-3 text-soft"><Face who={w} className="size-10" />{n}</figcaption></figure>)}</div></div></div></section>
);
export const Pricing = () => (
  <section id="pricing" className="scroll-mt-20 py-20 lg:py-28"><div className="wrap"><H2>Plans sized by event</H2><p className="mt-5 max-w-xl text-xl text-soft">Prices will be announced at launch. Every new studio starts on Starter.</p>
    <div className="glass mt-12 grid overflow-hidden rounded-panel lg:grid-cols-[1fr_1.25fr_1fr]">{(Object.keys(PLANS) as (keyof typeof PLANS)[]).map((k) => { const p = PLANS[k], hot = k === "STUDIO"; return (
      <div key={k} className={cn("p-7 sm:p-10", hot && "g-brand text-white")}><h3 className="text-3xl">{p.label}</h3><p className={cn("mt-1 text-lg", hot ? "text-white" : "text-soft")}>{{ STARTER: "For one family’s events", STUDIO: "For working photographers", HOUSE: "For event companies" }[k]}</p>
        <p className="display mt-8 text-5xl">{bytes(p.storageBytes)}</p><p className="mt-1">for {p.events.toLocaleString("en-IN")} events</p><Button asChild variant={hot ? "cta" : "glass"} className="mt-8"><Link to="/register">Start on Starter</Link></Button></div>); })}</div></div></section>
);
const QA = [["Do guests need an app or an account?", "No. The QR code opens in the phone’s browser and guests just type their name. An account is only needed to keep photos in a personal vault."], ["Are photos compressed?", "The original is stored untouched and that’s what people download. Smaller copies are made only for browsing."], ["Is face matching on by default?", "No. The organiser turns it on for an event, and each guest has to agree before their selfie is used. When it’s turned off, the event’s face data is deleted."], ["What if a guest uploads something inappropriate?", "Guest uploads wait for approval unless you choose otherwise. Anyone can report a photo, which hides it until you decide."], ["What happens if a QR code leaks?", "Replace it. The old code stops working and so does access for anyone who used it."], ["Which files work?", "JPEG, PNG, WebP, HEIC, MP4 and MOV."]];
export const Faq = () => (
  <section id="faq" className="scroll-mt-20 py-20 lg:py-28"><div className="wrap grid gap-10 lg:grid-cols-[.8fr_1.4fr]"><H2>Before you ask</H2><A.Root type="single" collapsible className="divide-y divide-line border-y border-line">{QA.map(([q, a]) => <A.Item key={q} value={q!}><A.Header asChild><h3><A.Trigger className="group flex w-full items-center justify-between gap-6 py-6 text-left text-2xl">{q}<Plus className="size-7 shrink-0 transition-transform group-data-[state=open]:rotate-45" /></A.Trigger></h3></A.Header><A.Content className="max-w-2xl pb-7 text-lg text-soft">{a}</A.Content></A.Item>)}</A.Root></div></section>
);
export const Footer = () => (
  <footer className="relative overflow-hidden bg-black text-white" data-theme="dark"><div className="g-dusk absolute inset-0 rotate-180 opacity-80" /><Bloom className="absolute -bottom-[70%] left-1/2 w-[110%] max-w-none -translate-x-1/2 opacity-70 max-sm:-bottom-[20%] max-sm:w-[220%]" />
    <div className="wrap relative pb-10 pt-24 lg:pt-36"><h2 className="max-w-4xl text-[clamp(3rem,8vw,7.5rem)]" style={{ fontStretch: "122%", fontWeight: 800 }}>Your next event is waiting</h2><Button asChild variant="cta" size="lg" className="mt-10"><Link to="/register">Create your first event</Link></Button>
      <div className="glass-deep mt-28 flex flex-wrap items-center justify-between gap-x-10 gap-y-6 rounded-panel p-6 sm:px-8"><Logo /><nav aria-label="Footer" className="flex flex-wrap gap-x-7 gap-y-3">{[["How it works", "#how"], ["Face matching", "#faces"], ["Pricing", "#pricing"], ["Questions", "#faq"]].map(([t, h]) => <a key={h} href={h} className="hover:underline">{t}</a>)}<Link to="/login" className="hover:underline">Sign in</Link></nav><p className="text-white/80">Made in India</p></div></div></footer>
);
