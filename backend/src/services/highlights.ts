import { execFile } from "node:child_process";
import fsp from "node:fs/promises";
import { promisify } from "node:util";
import type { Highlight } from "@palzoo/shared";
const run = promisify(execFile);
const W = 96, H = 54, FPS = 2, RATE = 8000, LEN = 4;
const median = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1] ?? 0, clamp = (v: number) => Math.max(0, Math.min(1, v));

/**
 * Finds stretches that stand out from the rest of the same video by movement and sound.
 * This is measurement, not understanding: it finds the cheer, not the reason for it.
 * Cost stays low: two tiny grey frames a second and 8 kHz mono audio.
 */
export async function findHighlights(file: string, duration: number): Promise<Highlight[]> {
  if (duration < LEN * 2) return [];
  const pix = `${file}.gray`, pcm = `${file}.pcm`;
  try {
    await run("ffmpeg", ["-y", "-v", "error", "-i", file, "-an", "-vf", `fps=${FPS},scale=${W}:${H},format=gray`, "-f", "rawvideo", pix]);
    const hasSound = await run("ffmpeg", ["-y", "-v", "error", "-i", file, "-vn", "-ac", "1", "-ar", String(RATE), "-f", "s16le", pcm]).then(() => true, () => false);
    const px = await fsp.readFile(pix), size = W * H, frames = Math.floor(px.length / size), secs = Math.floor(duration), diffs: number[] = [0], light: number[] = [];
    for (let f = 0; f < frames; f++) { let d = 0, l = 0; for (let i = 0; i < size; i++) { const v = px[f * size + i]!; l += v; if (f) d += Math.abs(v - px[(f - 1) * size + i]!); } light.push(l / size); if (f) diffs.push(d / size); }
    const usual = median(diffs), move = diffs.map((d) => (d > 45 ? usual : d)); // a jump that big is a cut, not movement
    const snd = hasSound ? await fsp.readFile(pcm) : Buffer.alloc(0), per: { m: number; l: number; dark: boolean }[] = [];
    for (let s = 0; s < secs; s++) {
      const fr = move.slice(s * FPS, (s + 1) * FPS); let sum = 0, n = 0;
      for (let i = s * RATE * 2; i + 1 < Math.min(snd.length, (s + 1) * RATE * 2); i += 2) { sum += snd.readInt16LE(i) ** 2; n++; }
      const db = n ? 20 * Math.log10(Math.sqrt(sum / n) / 32768 + 1e-6) : -120;
      per.push({ m: clamp(fr.reduce((a, b) => a + b, 0) / (fr.length || 1) / 14), l: clamp((db + 50) / 42), dark: (light[s * FPS] ?? 0) < 14 });
    }
    const wins = Array.from({ length: Math.max(0, secs - LEN + 1) }, (_, s) => { const w = per.slice(s, s + LEN), m = w.reduce((a, x) => a + x.m, 0) / LEN, l = w.reduce((a, x) => a + x.l, 0) / LEN; return { s, m, l, v: w.some((x) => x.dark) ? 0 : hasSound ? (m + l) / 2 : m }; });
    const base = median(wins.map((w) => w.v)), bm = median(wins.map((w) => w.m)), bl = median(wins.map((w) => w.l)), out: Highlight[] = [];
    for (const w of [...wins].sort((a, b) => b.v - a.v)) {
      if (out.length >= Math.min(6, 1 + Math.floor(duration / 15)) || w.v < base + 0.06) break; // nothing stands out: say so by returning less
      if (out.some((o) => Math.abs(o.start - w.s) < LEN + 2)) continue;
      out.push({ start: w.s, end: w.s + LEN, score: Math.round(w.v * 100) / 100, why: w.l - bl > w.m - bm ? "Loud" : "Lively" });
    }
    return out.sort((a, b) => a.start - b.start);
  } finally { await Promise.all([pix, pcm].map((f) => fsp.rm(f, { force: true }))); }
}
