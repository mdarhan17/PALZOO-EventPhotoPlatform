/** npm run recheck: measures every photo again. Run once after upgrading from 0.1.0, whose blur flags were wrong. */
import fsp from "node:fs/promises"; import os from "node:os"; import path from "node:path";
import mongoose from "mongoose";
import { config } from "./config";
import { MediaAsset, MediaMetadata } from "./models";
import { measure } from "./services/pipeline";
import { storage } from "./storage";
await mongoose.connect(config.MONGODB_URI); let n = 0, changed = 0; const f = path.join(os.tmpdir(), `recheck-${process.pid}`);
await MediaAsset.updateMany({ kind: "VIDEO", blurry: true }, { blurry: false });
for await (const m of MediaAsset.find({ kind: "IMAGE", status: "READY" }).cursor()) {
  await storage.fetchTo(m.previewKey!, f); const q = await measure(await fsp.readFile(f)); if (q.blurry !== m.blurry) changed++;
  await MediaAsset.updateOne({ _id: m._id }, { blurry: q.blurry, qualityScore: q.score }); await MediaMetadata.updateOne({ mediaId: m._id }, { sharpness: q.sharpness, brightness: q.brightness, contrast: q.contrast }); n++;
}
await fsp.rm(f, { force: true }); console.log(`Checked ${n} photos, corrected ${changed} blur flags.`); process.exit(0);
