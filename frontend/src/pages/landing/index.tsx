import { useState } from "react";
import { Link } from "react-router-dom";
import { Menu as MenuIcon, Moon, Sun, X } from "lucide-react";
import { Logo } from "@/components/brand";
import { Button } from "@/components/ui";
import { useTheme } from "@/stores/theme";
import { useMe, useTitle } from "@/hooks";
import { Hero } from "./Hero";
import { Faq, Features, FaceSearch, Footer, Meaning, Organisers, Photographers, Pricing, Scan, Steps, Voices } from "./Sections";
const LINKS = [["How it works", "#how"], ["Photographers", "#photographers"], ["Face matching", "#faces"], ["Pricing", "#pricing"]] as const;
export function ThemeButton() { const { theme, toggle } = useTheme(); return <Button variant="ghost" size="icon" onClick={toggle} aria-label={theme === "dark" ? "Use light theme" : "Use dark theme"}>{theme === "dark" ? <Sun /> : <Moon />}</Button>; }
export default function Landing() {
  const [open, setOpen] = useState(false), { data: me } = useMe(); useTitle("");
  return (
    <div className="overflow-x-clip">
      <a href="#main" className="sr-only z-50 rounded-full bg-yellow px-5 py-3 text-black focus:not-sr-only focus:fixed focus:left-4 focus:top-4">Skip to content</a>
      <header className="fixed inset-x-0 top-3 z-40"><div className="wrap"><div className="glass-deep rounded-[30px] py-2 pl-5 pr-2">
        <div className="flex items-center gap-2"><Link to="/" aria-label="PALZOO home" className="mr-auto"><Logo /></Link>
          <nav aria-label="Main" className="mr-3 hidden gap-1 lg:flex">{LINKS.map(([t, h]) => <a key={h} href={h} className="rounded-full px-4 py-2.5 leading-none hover:bg-ink/10">{t}</a>)}</nav>
          <ThemeButton />{!me && <Button asChild variant="ghost" size="sm" className="max-sm:hidden"><Link to="/login">Sign in</Link></Button>}<Button asChild variant="cta" size="sm" className="h-11"><Link to={me ? "/app" : "/register"}>{me ? "Open app" : "Start"}</Link></Button>
          <Button variant="ghost" size="icon" className="lg:hidden" aria-expanded={open} aria-label="Menu" onClick={() => setOpen(!open)}>{open ? <X /> : <MenuIcon />}</Button></div>
        {open && <nav aria-label="Menu" className="grid py-3 pr-3 lg:hidden">{LINKS.map(([t, h]) => <a key={h} href={h} onClick={() => setOpen(false)} className="display border-t border-line py-4 text-2xl">{t}</a>)}{!me && <Link to="/login" className="display border-t border-line py-4 text-2xl">Sign in</Link>}</nav>}
      </div></div></header>
      <main id="main"><Hero /><Meaning /><Scan /><Steps /><FaceSearch /><Photographers /><Features /><Organisers /><Voices /><Pricing /><Faq /></main><Footer />
    </div>
  );
}
