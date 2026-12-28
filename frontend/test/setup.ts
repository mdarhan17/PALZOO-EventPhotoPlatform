import "@testing-library/jest-dom/vitest";
import { afterEach } from "vitest"; import { cleanup } from "@testing-library/react";
afterEach(cleanup);
class Observer { observe() {} unobserve() {} disconnect() {} } Object.assign(globalThis, { IntersectionObserver: Observer, ResizeObserver: Observer }); window.matchMedia ??= (() => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })) as never;
