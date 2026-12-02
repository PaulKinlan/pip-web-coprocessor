export type CoprocessorMessageType =
  | "ROUTE_SYNC"
  | "PIN_NOTE"
  | "RUN_CHECK"
  | "CLEAR_NOTES"
  | "PING_COPROCESSOR";

export type CoprocessorSource = "host" | "pip" | "docked" | "tab";

export type NavigationMode = "navigation-api" | "full-reload" | "history" | "initial";

export type CheckStatus = "pending" | "passed" | "failed";

export type WorkspacePath = "/" | "/workspace/specs" | "/workspace/audit" | "/workspace/notes";

export interface RouteChecklistItem {
  readonly id: string;
  readonly label: string;
  readonly promptRule: string;
  readonly expectedSignal: string;
}

export interface RouteDocumentSpan {
  readonly id: string;
  readonly section: string;
  readonly tag: string;
  readonly excerpt: string;
  readonly detail: string;
}

export interface WorkspaceRoute {
  readonly path: WorkspacePath;
  readonly id: string;
  readonly navLabel: string;
  readonly title: string;
  readonly subtitle: string;
  readonly documentRole: string;
  readonly checklist: readonly RouteChecklistItem[];
  readonly spans: readonly RouteDocumentSpan[];
}

export interface RouteSyncMessage {
  type: "ROUTE_SYNC";
  source: CoprocessorSource;
  timestamp: number;
  path: WorkspacePath;
  navigationMode?: NavigationMode;
  documentTitle?: string;
  senderId?: string;
}

export interface PinNoteMessage {
  type: "PIN_NOTE";
  source: CoprocessorSource;
  timestamp: number;
  path: WorkspacePath;
  note: {
    id: string;
    text: string;
    spanId?: string;
    tag?: string;
  };
  senderId?: string;
}

export interface RunCheckMessage {
  type: "RUN_CHECK";
  source: CoprocessorSource;
  timestamp: number;
  path: WorkspacePath;
  checkId: string;
  status?: CheckStatus;
  detail?: string;
  senderId?: string;
}

export interface ClearNotesMessage {
  type: "CLEAR_NOTES";
  source: CoprocessorSource;
  timestamp: number;
  scope?: "all" | "route";
  path?: WorkspacePath;
  senderId?: string;
}

export interface PingCoprocessorMessage {
  type: "PING_COPROCESSOR";
  source: CoprocessorSource;
  timestamp: number;
  nonce?: string;
  activePath?: WorkspacePath;
  senderId?: string;
}

export type CoprocessorMessage =
  | RouteSyncMessage
  | PinNoteMessage
  | RunCheckMessage
  | ClearNotesMessage
  | PingCoprocessorMessage;

export type CoprocessorValidationResult =
  | { valid: true; message: CoprocessorMessage }
  | { valid: false; error: string };

export interface PinnedNote {
  id: string;
  path: WorkspacePath;
  text: string;
  spanId: string | null;
  tag: string;
  pinnedAt: number;
  source: CoprocessorSource;
}

export interface ChecklistRunState {
  status: CheckStatus;
  runCount: number;
  lastRunAt: number | null;
  source: string | null;
  detail: string | null;
}

export interface CoprocessorCommandSummary {
  type: CoprocessorMessageType;
  source: CoprocessorSource;
  timestamp: number;
  summary: string;
}

export interface CoprocessorState {
  currentPath: WorkspacePath;
  navigationCount: number;
  pinnedNotes: PinnedNote[];
  checklists: Record<WorkspacePath, Record<string, ChecklistRunState>>;
  lastCommand: CoprocessorCommandSummary | null;
  pingCount: number;
  lastPingAt: number | null;
  eventSeq: number;
}

export declare const CHANNEL_NAME: "pip_coprocessor_bus";
export declare const STORAGE_KEY: "pip_coprocessor_state_v1";
export declare const VALID_MESSAGE_TYPES: readonly CoprocessorMessageType[];
export declare const VALID_SOURCES: readonly CoprocessorSource[];
export declare const VALID_NAVIGATION_MODES: readonly NavigationMode[];
export declare const VALID_CHECK_STATUSES: readonly CheckStatus[];
export declare const WORKSPACE_ROUTES: readonly WorkspaceRoute[];
export declare const ROUTE_BY_PATH: Map<WorkspacePath, WorkspaceRoute>;

export declare function getRouteByPath(pathname: string): WorkspaceRoute | null;
export declare function createInitialCoprocessorState(initialPath?: string): CoprocessorState;
export declare function validateCoprocessorMessage(msg: unknown): CoprocessorValidationResult;
export declare function applyCoprocessorState(prevState: CoprocessorState, rawMessage: unknown): CoprocessorState;
export declare function normalizeCoprocessorState(snapshot: unknown, fallbackPath?: string): CoprocessorState;
