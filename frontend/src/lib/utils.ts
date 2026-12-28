import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";
const twMerge = extendTailwindMerge({ extend: { theme: { radius: ["photo", "panel"] } } });
export const cn = (...c: ClassValue[]) => twMerge(clsx(c));
export const bytes = (n: number) => { const u = ["B", "KB", "MB", "GB", "TB"]; let i = 0; while (n >= 1000 && i < 4) { n /= 1000; i++; } return `${n < 10 && i ? n.toFixed(1) : Math.round(n)} ${u[i]}`; };
export const day = (d: string | Date) => new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });
export const when = (d: string | Date) => { const s = (Date.now() - +new Date(d)) / 1000; return s < 60 ? "just now" : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 86400 ? `${Math.floor(s / 3600)} h ago` : day(d); };
export const count = (n: number, one: string, many = one + "s") => `${n.toLocaleString("en-IN")} ${n === 1 ? one : many}`;
export const secs = (n: number) => `${Math.floor(n / 60)}:${String(Math.floor(n % 60)).padStart(2, "0")}`;
export async function copy(text: string) { try { await navigator.clipboard.writeText(text); return true; } catch { return false; } }
/** A closing date means the end of that day, where the organiser is. */
export const endOf = (d: string) => (d ? new Date(`${d}T23:59:59`).toISOString() : null);
