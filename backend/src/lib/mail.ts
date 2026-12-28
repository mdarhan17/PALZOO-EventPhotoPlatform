import nodemailer from "nodemailer";
import { config, isProd } from "../config";
import { log } from "./logger";
const transport = config.SMTP_URL ? nodemailer.createTransport(config.SMTP_URL) : null;
/** Development outbox: without SMTP_URL nothing is sent. Messages are kept here and printed to the console. */
export const outbox: { to: string; subject: string; text: string }[] = [];
export async function sendMail(to: string, subject: string, text: string) {
  if (transport) { await transport.sendMail({ from: config.MAIL_FROM, to, subject, text }); return; }
  if (isProd) throw new Error("SMTP_URL is not configured");
  outbox.push({ to, subject, text });
  if (outbox.length > 200) outbox.shift();
  log.info(`[mail not sent, no SMTP_URL] to=${to} | ${subject} | ${text}`);
}
