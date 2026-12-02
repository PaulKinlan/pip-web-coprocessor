import type { CoprocessorMessage } from "./coprocessor-protocol.js";

export interface ChannelLike {
  postMessage(message: unknown): void;
  addEventListener(type: "message", listener: (event: { data: unknown }) => void): void;
  removeEventListener?(type: "message", listener: (event: { data: unknown }) => void): void;
  close?(): void;
}

export interface ChannelRouterOptions {
  hostChannel: ChannelLike | null;
  paneChannel: ChannelLike | null;
  hostSenderId: string;
  paneSenderId: string;
  onValidMessage: (message: CoprocessorMessage, receiverLabel: string) => void;
  onInvalidMessage: (rawMessage: unknown, receiverLabel: string, error: string) => void;
  onOutboundWire: (direction: string, status: string, payload: unknown, note?: string) => void;
}

export interface HandshakeProbeResult {
  ok: boolean;
  latencyMs: number;
  error?: string;
}

export interface ChannelRouter {
  dispatchFromHost(rawMessage: Record<string, unknown>): boolean;
  dispatchFromPane(rawMessage: Record<string, unknown>): boolean;
  dispatchSimulatedInvalid(): Record<string, unknown>;
  processIncomingMessage(rawMessage: unknown, receiverLabel: string): void;
  probeHandshake(activePath: string, timeoutMs?: number): Promise<HandshakeProbeResult>;
  destroy(): void;
}

export declare function createChannelRouter(options: ChannelRouterOptions): ChannelRouter;
