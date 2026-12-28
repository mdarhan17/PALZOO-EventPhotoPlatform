import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { EventDTO, MediaDTO } from "@palzoo/shared";
import { App } from "@/App";
import { FindMe } from "@/components/media/FindMe";
import { FindAll } from "@/pages/app/FindAll";
import { packColumns } from "@/components/media";
const routes: Record<string, (init: RequestInit) => [number, unknown]> = {}; const calls: string[] = [];
beforeEach(() => { for (const k in routes) delete routes[k]; calls.length = 0; vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => { const k = `${init.method ?? "GET"} ${url.replace("/api", "")}`; calls.push(k); const [status, body] = routes[k]?.(init) ?? [401, { ok: false, error: { code: "UNAUTHENTICATED", message: "Sign in" } }]; return new Response(JSON.stringify(body), { status }); })); });
const ok = (data: unknown): [number, unknown] => [200, { ok: true, data }], bad = (status: number, code: string, message: string): [number, unknown] => [status, { ok: false, error: { code, message } }];
const show = (ui: React.ReactNode, at = "/") => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={[at]}>{ui}</MemoryRouter></QueryClientProvider>);
const event = { id: "e1", title: "T", caps: ["view", "face"], albums: [], settings: {} } as unknown as EventDTO;

it("landing: picking a guest reports how many photos they are in", async () => {
  show(<App />); await userEvent.click(screen.getAllByRole("button", { name: "Zoya" })[0]!); expect(screen.getByText("Zoya is in 4 of 9 photos")).toBeInTheDocument();
});
it("landing: testimonials are labelled as demo content", () => { show(<App />); expect(screen.getByText(/Demo content/)).toBeInTheDocument(); });
it("sends signed-out visitors to sign in and back again", async () => { show(<App />, "/app/memories"); expect(await screen.findByRole("heading", { name: "Welcome back" }, { timeout: 5000 })).toBeInTheDocument(); });
it("shows the server's reason when sign-in fails", async () => {
  routes["GET /users/me"] = () => ok(null); routes["POST /auth/login"] = () => bad(401, "UNAUTHENTICATED", "Email or password is wrong."); show(<App />, "/login");
  await userEvent.type(await screen.findByLabelText("Email", {}, { timeout: 5000 }), "a@b.co"); await userEvent.type(screen.getByLabelText("Password"), "nope"); await userEvent.click(screen.getByRole("button", { name: "Sign in" })); expect(await screen.findByRole("alert")).toHaveTextContent("Email or password is wrong.");
});
describe("face matching", () => {
  it("cannot continue without ticking consent", async () => {
    routes["GET /events/e1/face"] = () => ok({ available: true, consented: false, searched: false, expiresAt: null, indexed: 3 }); routes["POST /events/e1/face/consent"] = () => ok({}); show(<FindMe event={event} />);
    const go = await screen.findByRole("button", { name: "Continue to selfie" }); expect(go).toBeDisabled(); await userEvent.click(screen.getByRole("checkbox")); await userEvent.click(go); await waitFor(() => expect(calls).toContain("POST /events/e1/face/consent"));
  });
  it("says so when the service is offline, and shows no results", async () => { routes["GET /events/e1/face"] = () => ok({ available: false, consented: false, searched: false, expiresAt: null, indexed: 0 }); show(<FindMe event={event} />); expect(await screen.findByText("Face matching isn’t available right now")).toBeInTheDocument(); expect(screen.queryByRole("img")).toBeNull(); });
});
it("masonry never moves photos already placed when more arrive", () => { const m = (i: number) => ({ id: String(i), width: 100, height: 80 + ((i * 37) % 90) }) as MediaDTO, a = Array.from({ length: 20 }, (_, i) => m(i)), one = packColumns(a, 3), two = packColumns([...a, ...Array.from({ length: 20 }, (_, i) => m(i + 20))], 3); one.forEach((c, i) => expect(two[i]!.slice(0, c.length)).toEqual(c)); });
it("multi-event search: nothing is ticked in advance and consent needs a choice", async () => {
  routes["GET /face/events"] = () => ok({ available: true, events: [{ id: "a", title: "First", category: "WEDDING", startsAt: "2026-12-20", coverUrl: null, searched: false }, { id: "b", title: "Second", category: "CONCERT", startsAt: "2026-12-21", coverUrl: null, searched: false }] }); show(<FindAll />);
  expect(await screen.findByRole("button", { name: "Pick at least one event" })).toBeDisabled(); for (const c of screen.getAllByRole("checkbox")) expect(c).not.toBeChecked();
  await userEvent.click(screen.getByRole("checkbox", { name: /Second/ })); await userEvent.click(screen.getByRole("button", { name: /I agree for 1 event/ })); expect(screen.getByRole("button", { name: "Open camera" })).toBeInTheDocument();
});
