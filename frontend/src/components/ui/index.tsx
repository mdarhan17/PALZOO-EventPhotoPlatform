import { forwardRef, useId, type ComponentProps, type ReactNode } from "react";
import * as D from "@radix-ui/react-dialog"; import * as M from "@radix-ui/react-dropdown-menu"; import * as Sw from "@radix-ui/react-switch"; import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { LoaderCircle, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Mark } from "@/components/brand";

const button = cva("relative inline-flex shrink-0 select-none items-center justify-center gap-2 rounded-full font-medium leading-none transition-[background,filter,opacity,transform] duration-150 active:scale-[.98] disabled:pointer-events-none disabled:opacity-45 [&_svg]:size-[1.15em] [&_svg]:shrink-0", {
  variants: {
    variant: {
      cta: "bg-yellow font-semibold text-black shadow-[inset_0_1px_0_rgb(255_255_255/.7),0_10px_34px_-12px_rgb(255_227_65/.55)] hover:brightness-95",
      brand: "g-brand font-semibold text-white shadow-[inset_0_1px_0_rgb(255_255_255/.35)] hover:brightness-110",
      glass: "glass text-ink hover:brightness-125 light:hover:brightness-95",
      ghost: "text-ink hover:bg-ink/10",
      danger: "bg-magenta/15 text-pop hover:bg-magenta/25",
    },
    size: { sm: "h-10 px-4 text-[.95rem]", md: "h-12 px-6", lg: "h-14 px-8 text-lg", icon: "size-11" },
  }, defaultVariants: { variant: "glass", size: "md" },
});
export const Button = forwardRef<HTMLButtonElement, ComponentProps<"button"> & VariantProps<typeof button> & { asChild?: boolean; busy?: boolean }>(({ className, variant, size, asChild, busy, children, disabled, ...p }, ref) => {
  if (asChild) return <Slot ref={ref} className={cn(button({ variant, size }), className)} {...p}>{children}</Slot>;
  return <button ref={ref} type="button" className={cn(button({ variant, size }), className)} disabled={disabled || busy} aria-busy={busy} {...p}>{busy && <LoaderCircle className="animate-spin" />}{children}</button>;
});
Button.displayName = "Button";

const field = "w-full rounded-2xl border border-line bg-ink/[.06] px-4 text-ink placeholder:text-soft/80 transition-colors hover:border-ink/30 focus:border-cyan focus:outline-none light:bg-white/80";
export const Input = forwardRef<HTMLInputElement, ComponentProps<"input">>(({ className, ...p }, r) => <input ref={r} className={cn(field, "h-12", className)} {...p} />); Input.displayName = "Input";
export const Textarea = forwardRef<HTMLTextAreaElement, ComponentProps<"textarea">>(({ className, ...p }, r) => <textarea ref={r} rows={3} className={cn(field, "py-3", className)} {...p} />); Textarea.displayName = "Textarea";
export const Select = ({ className, ...p }: ComponentProps<"select">) => <select className={cn(field, "h-12 appearance-none bg-[length:10px] bg-[right_1rem_center] bg-no-repeat pr-10 [&>option]:bg-raised [&>option]:text-ink", className)} style={{ backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 10 6'%3E%3Cpath d='M1 1l4 4 4-4' stroke='%238f8ab0' stroke-width='1.6' fill='none'/%3E%3C/svg%3E")` }} {...p} />;
export function Field({ label, hint, error, children }: { label: string; hint?: ReactNode; error?: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return <div className="grid gap-1.5"><label htmlFor={id} className="font-medium">{label}</label>{children(id)}{error ? <p role="alert" className="text-[.95rem] text-pop">{error}</p> : hint && <p className="text-[.95rem] text-soft">{hint}</p>}</div>;
}
export function Toggle({ label, hint, checked, onChange, disabled }: { label: string; hint?: ReactNode; checked: boolean; onChange(v: boolean): void; disabled?: boolean }) {
  const id = useId();
  return <div className="flex items-start justify-between gap-5 py-3"><label htmlFor={id} className="cursor-pointer"><span className="font-medium">{label}</span>{hint && <span className="mt-0.5 block text-[.95rem] text-soft">{hint}</span>}</label><Sw.Root id={id} checked={checked} onCheckedChange={onChange} disabled={disabled} className="relative mt-0.5 h-8 w-14 shrink-0 rounded-full border border-line bg-ink/15 transition-colors data-[state=checked]:border-transparent data-[state=checked]:bg-magenta disabled:opacity-50"><Sw.Thumb className="block size-6 translate-x-[3px] rounded-full bg-white shadow transition-transform data-[state=checked]:translate-x-[27px]" /></Sw.Root></div>;
}
/** Centred panel on large screens, bottom drawer on phones. */
export function Modal({ open, onOpenChange, title, description, children, wide }: { open: boolean; onOpenChange(v: boolean): void; title: string; description?: string; children: ReactNode; wide?: boolean }) {
  return (
    <D.Root open={open} onOpenChange={onOpenChange}><D.Portal>
      <D.Overlay className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm" />
      <D.Content {...(description ? {} : { "aria-describedby": undefined })} className={cn("glass-deep fixed inset-x-0 bottom-0 z-50 max-h-[90dvh] overflow-y-auto rounded-t-panel p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] text-ink focus:outline-none sm:inset-x-auto sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:w-[calc(100%-3rem)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-panel sm:p-8", wide ? "sm:max-w-3xl" : "sm:max-w-lg")}>
        <div className="mb-5 flex items-start justify-between gap-4"><div><D.Title className="text-2xl">{title}</D.Title>{description && <D.Description className="mt-2 text-soft">{description}</D.Description>}</div><D.Close asChild><Button variant="ghost" size="icon" aria-label="Close" className="-mr-2 -mt-2"><X /></Button></D.Close></div>
        {children}
      </D.Content></D.Portal></D.Root>
  );
}
export function Menu({ trigger, children }: { trigger: ReactNode; children: ReactNode }) { return <M.Root><M.Trigger asChild>{trigger}</M.Trigger><M.Portal><M.Content align="end" sideOffset={10} className="glass-deep z-50 min-w-56 rounded-3xl p-2 text-ink">{children}</M.Content></M.Portal></M.Root>; }
export const MenuItem = ({ className, ...p }: ComponentProps<typeof M.Item>) => <M.Item className={cn("flex min-h-11 cursor-pointer items-center gap-3 rounded-2xl px-3 outline-none data-[highlighted]:bg-ink/10 [&_svg]:size-5", className)} {...p} />;
export const Panel = ({ className, ...p }: ComponentProps<"section">) => <section className={cn("glass rounded-panel p-5 sm:p-7", className)} {...p} />;
export const Tag = ({ tone = "plain", className, ...p }: ComponentProps<"span"> & { tone?: "plain" | "good" | "warn" | "bad" }) => <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1 text-[.9rem] leading-tight", { plain: "bg-ink/10 text-ink", good: "bg-cyan/20 text-ink", warn: "bg-yellow text-black", bad: "bg-magenta/25 text-ink" }[tone], className)} {...p} />;
export const Bar = ({ value, className, label }: { value: number; className?: string; label?: string }) => <div role="progressbar" aria-label={label ?? "Progress"} aria-valuenow={Math.round(value * 100)} aria-valuemin={0} aria-valuemax={100} className={cn("h-2 overflow-hidden rounded-full bg-ink/15", className)}><div className="g-party h-full rounded-full transition-[width] duration-300" style={{ width: `${Math.min(100, value * 100)}%` }} /></div>;
export function Chips<T extends string>({ value, onChange, options, label }: { value: T; onChange(v: NoInfer<T>): void; options: { value: NoInfer<T>; label: ReactNode }[]; label: string }) {
  return <div role="group" aria-label={label} className="no-bar -mx-5 flex gap-2 overflow-x-auto px-5 py-1 sm:mx-0 sm:flex-wrap sm:px-0">{options.map((o) => <button key={o.value} aria-pressed={value === o.value} onClick={() => onChange(o.value)} className={cn("h-11 shrink-0 rounded-full border border-line px-5 leading-none transition-colors", value === o.value ? "border-transparent bg-ink font-medium text-ground" : "text-soft hover:text-ink")}>{o.label}</button>)}</div>;
}
export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return <div className="relative grid min-h-72 place-items-center overflow-hidden rounded-panel border border-line px-6 py-14 text-center"><Mark className="absolute -bottom-24 -right-16 size-72 opacity-25" /><div className="relative max-w-md"><h3 className="text-2xl">{title}</h3>{children && <div className="mt-3 text-soft">{children}</div>}{action && <div className="mt-6 flex flex-wrap justify-center gap-3">{action}</div>}</div></div>;
}
export const Failed = ({ error, retry }: { error: Error; retry?: () => void }) => <Empty title="That didn't load" action={retry && <Button onClick={retry}>Try again</Button>}>{error.message}</Empty>;
export const Skeletons = ({ n = 8 }: { n?: number }) => <div className="masonry" aria-busy aria-label="Loading">{Array.from({ length: n }, (_, i) => <div key={i} className="skeleton rounded-photo" style={{ height: 150 + ((i * 67) % 140) }} />)}</div>;
export const Spinner = () => <div className="grid min-h-[50dvh] place-items-center" role="status" aria-label="Loading"><Mark className="size-14 animate-[turn_5s_linear_infinite]" /></div>;
