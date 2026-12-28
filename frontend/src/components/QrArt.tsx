import { useMemo } from "react";
import QRCode from "qrcode";
/** Dark modules on white, always. Style lives around the code, never in it, so every phone can read it. */
export function QrArt({ value, className }: { value: string; className?: string }) {
  const { n, d } = useMemo(() => { const { modules } = QRCode.create(value, { errorCorrectionLevel: "M" }); let d = ""; for (let y = 0; y < modules.size; y++) for (let x = 0; x < modules.size; x++) if (modules.get(y, x)) d += `M${x} ${y}h1v1h-1z`; return { n: modules.size, d }; }, [value]);
  return <svg viewBox={`-2 -2 ${n + 4} ${n + 4}`} className={className} role="img" aria-label="QR code" shapeRendering="crispEdges"><rect x="-2" y="-2" width={n + 4} height={n + 4} fill="#fff" /><path d={d} fill="#080812" /></svg>;
}
