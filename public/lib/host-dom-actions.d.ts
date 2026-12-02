export interface HostHighlightRecord {
  id: string;
  routePath: string;
  kind: "quote" | "span";
  quote: string | null;
  spanId: string | null;
  label: string;
  createdAt: number;
}

export interface CapturedHostSelection {
  text: string;
  routePath: string;
  spanId: string | null;
}

export interface HostHighlightStore {
  applyHighlight(
    doc: Document | null,
    mainEl: HTMLElement | null,
    routePath: string,
    selection: CapturedHostSelection | null
  ): { ok: boolean; record?: HostHighlightRecord; reason?: string };
  reapplyForRoute(doc: Document, mainEl: HTMLElement | null, routePath: string): number;
  undoLast(
    mainEl: HTMLElement | null,
    activeRoutePath: string
  ): { ok: boolean; undone?: HostHighlightRecord; domRemoved?: boolean };
  getStack(): readonly HostHighlightRecord[];
  clear(mainEl: HTMLElement | null): void;
}

export declare function normalizeSelectedText(raw: string, maxLen?: number): string;
export declare function readLiveHostSelection(
  win: Window,
  mainEl: HTMLElement | null,
  routePath: string
): CapturedHostSelection | null;
export declare function wrapQuoteInDom(
  doc: Document,
  rootEl: HTMLElement,
  quote: string,
  highlightId: string
): boolean;
export declare function removeHighlightFromDom(
  mainEl: HTMLElement | null,
  highlightId: string
): boolean;
export declare function createHostHighlightStore(): HostHighlightStore;
