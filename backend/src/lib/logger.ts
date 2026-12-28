import pino from "pino";
import { config } from "../config";
export const log = pino({ level: config.NODE_ENV === "test" ? "silent" : "info", redact: ["req.headers.cookie", "req.headers.authorization", "res.headers['set-cookie']"] });
