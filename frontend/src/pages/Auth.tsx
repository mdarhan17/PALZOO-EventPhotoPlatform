import { useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { UserDTO } from "@palzoo/shared";
import { api, ApiError } from "@/lib/api";
import { useMe, useTitle } from "@/hooks";
import { Bloom, Glow, Logo, Scene } from "@/components/brand";
import { Button, Field, Input } from "@/components/ui";
type Mode = "login" | "register" | "verify" | "forgot" | "reset";
const TXT: Record<Mode, [string, string]> = { login: ["Welcome back", "Sign in"], register: ["Start with one event", "Create account"], verify: ["Check your email", "Confirm"], forgot: ["Reset your password", "Send code"], reset: ["Choose a new password", "Save password"] };
export default function Auth({ start }: { start: Mode }) {
  const [mode, setMode] = useState<Mode>(start), [f, setF] = useState({ name: "", email: "", password: "", organizationName: "", code: "" }), [err, setErr] = useState<Record<string, string>>({}), [busy, setBusy] = useState(false), nav = useNavigate(), [q] = useSearchParams(), qc = useQueryClient(), { data: me } = useMe();
  const raw = q.get("next") ?? "/app", next = /^\/(?![/\\])/.test(raw) ? raw : "/app"; useTitle(TXT[mode][1]);
  if (me) return <Navigate to={next} replace />;
  const go = (m: Mode) => { setMode(m); setErr({}); setF((x) => ({ ...x, code: "", ...(m === "reset" ? { password: "" } : {}) })); }, bind = (k: keyof typeof f) => ({ value: f[k], onChange: (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value }) });
  const enter = (u: UserDTO) => { qc.setQueryData(["me"], u); nav(next, { replace: true }); };
  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setErr({});
    try {
      if (mode === "login") enter(await api.post("/auth/login", { email: f.email, password: f.password }));
      if (mode === "register") { await api.post("/auth/register", { name: f.name, email: f.email, password: f.password, organizationName: f.organizationName.trim() || undefined }); go("verify"); }
      if (mode === "verify") enter(await api.post("/auth/verify", { email: f.email, code: f.code }));
      if (mode === "forgot") { await api.post("/auth/forgot", { email: f.email }); go("reset"); }
      if (mode === "reset") enter(await api.post("/auth/reset", { email: f.email, code: f.code, password: f.password }));
    } catch (x) { const a = x as ApiError; if (a.code === "EMAIL_UNVERIFIED") go("verify"); setErr({ ...Object.fromEntries((Array.isArray(a.details) ? a.details : []).map((d) => [d.path, d.message])), form: a.message }); } finally { setBusy(false); }
  }
  const code = <Field label="6-digit code" hint={`Sent to ${f.email || "your email"}. It works for 10 minutes.`} error={err.code}>{(id) => <Input id={id} inputMode="numeric" autoComplete="one-time-code" maxLength={6} required className="h-16 text-center font-display text-3xl tracking-[.35em]" {...bind("code")} />}</Field>;
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.1fr_1fr]"><Glow />
      <div className="relative hidden overflow-hidden lg:block"><Scene kind={mode === "register" ? "dance" : "sparkler"} className="absolute inset-0" /><div className="absolute inset-0 bg-gradient-to-r from-transparent to-ground/40" /></div>
      <div className="relative grid content-center overflow-hidden px-5 py-12"><Bloom className="absolute -right-1/2 -top-1/4 -z-10 w-[56rem] max-w-none opacity-35 lg:hidden" />
        <form onSubmit={submit} className="glass mx-auto grid w-full max-w-md gap-5 rounded-panel p-6 sm:p-9"><Link to="/" aria-label="PALZOO home" className="mb-3 w-fit"><Logo /></Link><h1 className="text-4xl">{TXT[mode][0]}</h1>
          {mode === "register" && <Field label="Your name" error={err.name}>{(id) => <Input id={id} autoComplete="name" required {...bind("name")} />}</Field>}
          {mode !== "verify" && mode !== "reset" && <Field label="Email" error={err.email}>{(id) => <Input id={id} type="email" autoComplete="email" required {...bind("email")} />}</Field>}
          {(mode === "verify" || mode === "reset") && code}
          {(mode === "login" || mode === "register" || mode === "reset") && <Field label={mode === "reset" ? "New password" : "Password"} hint={mode !== "login" && "At least 8 characters"} error={err.password}>{(id) => <Input id={id} type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} minLength={mode === "login" ? 1 : 8} required {...bind("password")} />}</Field>}
          {mode === "register" && <Field label="Studio or company" hint="Leave empty if you’re only joining events">{(id) => <Input id={id} autoComplete="organization" {...bind("organizationName")} />}</Field>}
          {err.form && !err.code && <p role="alert" className="text-pop">{err.form}</p>}
          <Button type="submit" variant="cta" busy={busy}>{TXT[mode][1]}</Button>
          <div className="flex flex-wrap justify-between gap-3 [&_button]:min-h-10 [&_button]:underline [&_button]:underline-offset-4">{mode === "login" && <><button type="button" onClick={() => go("register")}>Create an account</button><button type="button" onClick={() => go("forgot")}>Forgot password</button></>}{(mode === "register" || mode === "forgot" || mode === "reset") && <button type="button" onClick={() => go("login")}>Back to sign in</button>}{mode === "verify" && <><button type="button" onClick={() => go("login")}>Back to sign in</button><button type="button" onClick={() => void api.post("/auth/resend", { email: f.email }).then(() => toast.success("New code sent"), (e) => toast.error(e.message))}>Send a new code</button></>}</div></form></div></div>);
}
