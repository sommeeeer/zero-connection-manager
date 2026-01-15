import type { useConnectionState } from "@rocicorp/zero/react";

/*
	Silent connection state machine for Zero.
	- Retries on error with exponential backoff
	- Attempts re-auth on needs-auth
	- Reconnects on browser online
	- Logs breadcrumbs; performs final-failure logout after a max window
*/

export type ConnectionStateName = ReturnType<typeof useConnectionState>["name"];

export interface ConnectionStateInfo {
  name: ConnectionStateName;
  reason?: string;
}

export interface ConnectionDeps {
  connect: () => Promise<void> | void;
  refreshAuth: () => Promise<string | undefined>;
  logout: () => Promise<void> | void;
  now: () => number;
  setTimeout: (fn: () => void, ms: number) => number;
  clearTimeout: (id: number) => void;
  logBreadcrumb: (from: string | null, to: string, reason?: string) => void;
  logError: (error: unknown) => void;
  maxRetryWindowMs: number;
  backoffBaseMs: number;
  backoffCapMs: number;
  jitter: boolean;
}

export class ConnectionStateMachine {
  private readonly deps: ConnectionDeps;
  private attempt = 0;

  private timerId: number | null = null;
  private firstErrorAt: number | null = null;
  private firstNeedsAuthAt: number | null = null;
  private lastState: ConnectionStateName | null = null;

  constructor(deps: ConnectionDeps) {
    this.deps = deps;
  }

  onStateChange(state: ConnectionStateInfo): void {
    this.deps.logBreadcrumb(this.lastState, state.name, state.reason);
    this.lastState = state.name;

    // Always clear any scheduled reconnect when the state changes.
    this.clearTimer();

    switch (state.name) {
      case "connected": {
        this.reset();
        return;
      }
      case "connecting": {
        // Let Zero queue writes; do nothing.
        return;
      }
      case "disconnected": {
        // Zero retries every few seconds; no extra action here.
        return;
      }
      case "closed": {
        // Zero retries every few seconds; no extra action here.
        return;
      }
      case "error": {
        this.handleError();
        return;
      }
      case "needs-auth": {
        void this.handleNeedsAuth();
        return;
      }
      default: {
        // Exhaustiveness guarantee
        const _exhaustive: never = state.name;
        void _exhaustive;
      }
    }
  }

  onOnline(): void {
    // If offline or in error, try to reconnect immediately.
    if (this.lastState === "disconnected" || this.lastState === "error") {
      this.clearTimer();
      try {
        void this.deps.connect();
      } catch (e) {
        this.deps.logError(e);
      }
    }
  }

  private handleError(): void {
    const now = this.deps.now();
    if (this.firstErrorAt == null) {
      this.firstErrorAt = now;
    }
    const elapsed = now - this.firstErrorAt;
    if (elapsed > this.deps.maxRetryWindowMs) {
      // Give up and logout
      try {
        void this.deps.logout();
      } catch (e) {
        this.deps.logError(e);
      }
      return;
    }
    this.scheduleReconnect();
  }

  private async handleNeedsAuth(): Promise<void> {
    const now = this.deps.now();
    if (this.firstNeedsAuthAt == null) {
      this.firstNeedsAuthAt = now;
    }
    const elapsed = now - this.firstNeedsAuthAt;
    if (elapsed > this.deps.maxRetryWindowMs) {
      try {
        void this.deps.logout();
      } catch (e) {
        this.deps.logError(e);
      }
      return;
    }

    try {
      await this.deps.refreshAuth();
      // Regardless of token value, try to connect; server will decide.
      await this.deps.connect();
    } catch (e) {
      this.deps.logError(e);
      // Schedule a reconnect attempt with backoff in case immediate connect fails.
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect(): void {
    const delay = this.nextBackoffDelayMs(this.attempt);
    this.attempt += 1;
    this.timerId = this.deps.setTimeout(() => {
      try {
        void this.deps.connect();
      } catch (e) {
        this.deps.logError(e);
      }
    }, delay);
  }

  private nextBackoffDelayMs(attempt: number): number {
    const base = this.deps.backoffBaseMs;
    const cap = this.deps.backoffCapMs;
    const exp = Math.min(cap, base * Math.pow(2, attempt));
    if (!this.deps.jitter) {
      return exp;
    }
    // Full jitter: random between 0 and exp
    return Math.floor(Math.random() * exp);
  }

  private clearTimer(): void {
    if (this.timerId != null) {
      this.deps.clearTimeout(this.timerId);
      this.timerId = null;
    }
  }

  private reset(): void {
    this.attempt = 0;
    this.firstErrorAt = null;
    this.firstNeedsAuthAt = null;
    this.clearTimer();
  }
}
