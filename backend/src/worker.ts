import mongoose from "mongoose";
import { config } from "./config";
import { log } from "./lib/logger";
import { startWorker } from "./services/queue";
if (!config.REDIS_URL) throw new Error("A separate worker needs REDIS_URL. Without Redis, the API processes media itself.");
await mongoose.connect(config.MONGODB_URI); startWorker(); log.info("Worker ready");
