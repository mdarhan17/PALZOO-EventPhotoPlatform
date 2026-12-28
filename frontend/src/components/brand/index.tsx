import { useId, useMemo } from "react";
import { portrait, scene, SCENES, type Guest, type SceneKind } from "@palzoo/shared";
import { cn } from "@/lib/utils";
/** The mark: a camera iris whose eight blades open like a marigold. */
const BLADE = "M50 38C36 33 33 14 47 4C60 8 65 24 50 38z";
const HUE = ["#ff2d95", "#9747ff", "#7028e8", "#245bff", "#19d9f2", "#9747ff", "#ff2d95", "#ffe341"];
export function Mark({ className }: { className?: string }) {
  return <svg viewBox="0 0 100 100" className={className} aria-hidden>{HUE.map((c, i) => <path key={i} d={BLADE} fill={c} opacity={0.92} transform={`rotate(${i * 45} 50 50)`} />)}</svg>;
}
export const Logo = ({ className }: { className?: string }) => <span className={cn("inline-flex items-center gap-2 text-ink", className)}><Mark className="size-8" /><span className="display text-[1.45rem] leading-none tracking-[-0.03em]" style={{ fontStretch: "125%", fontWeight: 800 }}>PALZOO</span></span>;
/** The mark at architectural scale: glass blades that turn very slowly behind content. */
export function Bloom({ className, blades = 12 }: { className?: string; blades?: number }) {
  const id = useId();
  return (
    <svg viewBox="0 0 1000 1000" className={cn("turn pointer-events-none", className)} aria-hidden>
      <defs>
        <linearGradient id={id + "a"} x1="0" y1="0" x2="0" y2="1"><stop stopColor="#ff2d95" stopOpacity=".95" /><stop offset=".6" stopColor="#7028e8" stopOpacity=".7" /><stop offset="1" stopColor="#7028e8" stopOpacity="0" /></linearGradient>
        <linearGradient id={id + "b"} x1="0" y1="0" x2="0" y2="1"><stop stopColor="#9747ff" stopOpacity=".9" /><stop offset=".6" stopColor="#245bff" stopOpacity=".5" /><stop offset="1" stopColor="#245bff" stopOpacity="0" /></linearGradient>
      </defs>
      <g>{Array.from({ length: blades }, (_, i) => <path key={i} d="M500 430C390 380 350 150 470 20C600 90 640 300 500 430z" fill={`url(#${id}${i % 2 ? "b" : "a"})`} stroke="#fff" strokeOpacity=".28" strokeWidth="1.5" transform={`rotate(${(i * 360) / blades} 500 500)`} style={{ mixBlendMode: "screen" }} />)}</g>
    </svg>
  );
}
export const Glow = ({ className }: { className?: string }) => (
  <div className={cn("pointer-events-none fixed inset-0 -z-10 overflow-hidden", className)} aria-hidden>
    <div className="blob drift -left-[12%] -top-[18%] size-[46rem] max-w-[95vw] bg-purple opacity-40 light:opacity-25" />
    <div className="blob drift -right-[14%] top-[22%] size-[34rem] max-w-[80vw] bg-magenta opacity-[.17] light:opacity-[.16]" style={{ animationDelay: "-9s" }} />
    <div className="blob drift bottom-[-24%] left-[26%] size-[36rem] max-w-[80vw] bg-blue opacity-[.16]" style={{ animationDelay: "-17s" }} />
  </div>
);
export function Scene({ kind, seed = 1, className, title }: { kind: SceneKind; seed?: number; className?: string; title?: string }) {
  const html = useMemo(() => scene(kind, seed), [kind, seed]);
  return <div role="img" aria-label={title ?? SCENES.find((s) => s.kind === kind)!.title} className={cn("scene overflow-hidden", className)} dangerouslySetInnerHTML={{ __html: html }} />;
}
export function Face({ who, className }: { who: Guest; className?: string }) { const html = useMemo(() => portrait(who), [who]); return <span aria-hidden className={cn("scene block overflow-hidden rounded-full", className)} dangerouslySetInnerHTML={{ __html: html }} />; }
