import type { CoprocessorState } from "./coprocessor-protocol.js";
import type { HandshakeProbeResult } from "./channel-router.js";

export interface ProbeResult {
  status: "passed" | "failed";
  detail: string;
}

export interface RuntimeProbeContext {
  hasDocumentPipApi: boolean;
  isFramed: boolean;
  hasBroadcastChannel: boolean;
  hasNavigationApi: boolean;
  useNavigationApi: boolean;
  origin: string;
  userActivation: { isActive: boolean; hasBeenActive: boolean } | null;
  probeHandshake: (activePath: string) => Promise<HandshakeProbeResult>;
  measureContainerLayout: () => {
    widthPx: number | null;
    statsColumns: number | null;
    compactActive: boolean;
  };
  getCspHeader: () => Promise<string | null>;
  scanDomSafety: () => {
    scannedElements: number;
    inlineScripts: number;
    inlineEventAttrs: number;
  };
  inspectDockedFallback: () => {
    dockedElementPresent: boolean;
    activeSurface: "document-pip" | "docked";
    mounted: boolean;
  };
  checkStorageAccess: () => boolean;
  state: CoprocessorState;
  wireEntries: ReadonlyArray<{ direction: string; status: string; payload: unknown }>;
}

export declare function executeRuntimeProbe(
  checkId: string,
  ctx: RuntimeProbeContext
): Promise<ProbeResult>;
