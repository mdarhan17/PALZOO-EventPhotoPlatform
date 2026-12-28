/** Landing page alone, as one HTML file to share for design review: npm run build:preview -w frontend */
import { createRoot } from "react-dom/client";
import { Link, MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import "../src/styles/index.css";
import Landing from "../src/pages/landing";
import { Button, Empty } from "../src/components/ui";
const qc = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } });
const Note = () => <div className="wrap grid min-h-dvh place-items-center"><Empty title="This part needs the running app" action={<Button asChild variant="cta"><Link to="/">Back to the landing page</Link></Button>}>You’re looking at a preview of the landing page only. Start the project to sign up and create events.</Empty></div>;
createRoot(document.getElementById("root")!).render(<QueryClientProvider client={qc}><MemoryRouter><Routes><Route path="/" element={<Landing />} /><Route path="*" element={<Note />} /></Routes></MemoryRouter></QueryClientProvider>);
