import { beforeEach, describe, expect, it } from "bun:test";
import { ConnectionStateMachine } from "./connection-state-machine";
import type { ConnectionStateInfo, ConnectionStateName } from "./connection-state-machine";

class FakeTimers {
  public nowMs = 0;
  private nextId = 1;
  private timers: Map<number, { at: number; fn: () => void }> = new Map();

  now = () => this.nowMs;
  setTimeout = (fn: () => void, ms: number) => {
    const id = this.nextId++;
    this.timers.set(id, { at: this.nowMs + ms, fn });
    return id;
  };
  clearTimeout = (id: number) => {
    this.timers.delete(id);
  };
  advance(ms: number) {
    const target = this.nowMs + ms;
    while (true) {
      let nextAt = Infinity;
      let nextId: number | null = null;
      for (const [id, t] of this.timers.entries()) {
        if (t.at < nextAt) {
          nextAt = t.at;
          nextId = id;
        }
      }
      if (nextId == null || nextAt > target) {
        this.nowMs = target;
        break;
      }
      this.nowMs = nextAt;
      const t = this.timers.get(nextId);
      if (t) {
        this.timers.delete(nextId);
        t.fn();
      }
    }
  }
}

function makeState(name: ConnectionStateName, reason?: string): ConnectionStateInfo {
  return { name, reason };
}

describe("ConnectionStateMachine", () => {
  let timers: FakeTimers;
  beforeEach(() => {
    timers = new FakeTimers();
  });

  it("retries on error with exponential backoff and logs out after window", () => {
    let connectCalls = 0;
    let logoutCalls = 0;
    const machine = new ConnectionStateMachine({
      connect: async () => {
        connectCalls++;
      },
      refreshAuth: async () => undefined,
      logout: async () => {
        logoutCalls++;
      },
      now: timers.now,
      setTimeout: timers.setTimeout,
      clearTimeout: timers.clearTimeout,
      logBreadcrumb: () => {},
      logError: () => {},
      maxRetryWindowMs: 10_000,
      backoffBaseMs: 1_000,
      backoffCapMs: 8_000,
      jitter: false,
    });

    // Enter error -> schedule 1s
    machine.onStateChange(makeState("error", "e1"));
    expect(connectCalls).toBe(0);
    timers.advance(1_000);
    expect(connectCalls).toBe(1);

    // Still error -> schedule 2s
    machine.onStateChange(makeState("error", "e2"));
    timers.advance(2_000);
    expect(connectCalls).toBe(2);

    // Still within window: schedule 4s
    machine.onStateChange(makeState("error", "e3"));
    timers.advance(4_000);
    expect(connectCalls).toBe(3);
    expect(logoutCalls).toBe(0);

    // Exceed window now (1+2+4 = 7s elapsed so far). One more error after 4s (advance 4s) pushes to 11s
    machine.onStateChange(makeState("error", "e4"));
    timers.advance(4_000);
    // Before scheduling next, it should detect window exceeded on next error transition
    machine.onStateChange(makeState("error", "e5"));
    expect(logoutCalls).toBe(1);
  });

  it("needs-auth triggers refresh and reconnect", async () => {
    let connectCalls = 0;
    let refreshed = false;
    const machine = new ConnectionStateMachine({
      connect: async () => {
        connectCalls++;
      },
      refreshAuth: async () => {
        refreshed = true;
        return "token";
      },
      logout: async () => {},
      now: timers.now,
      setTimeout: timers.setTimeout,
      clearTimeout: timers.clearTimeout,
      logBreadcrumb: () => {},
      logError: () => {},
      maxRetryWindowMs: 10_000,
      backoffBaseMs: 1_000,
      backoffCapMs: 8_000,
      jitter: false,
    });

    machine.onStateChange(makeState("needs-auth"));
    await Promise.resolve();
    expect(refreshed).toBe(true);
    expect(connectCalls).toBe(1);
  });

  it("needs-auth final-failure logs out after window", async () => {
    let logoutCalls = 0;
    const machine = new ConnectionStateMachine({
      connect: async () => {},
      refreshAuth: async () => undefined,
      logout: async () => {
        logoutCalls++;
      },
      now: timers.now,
      setTimeout: timers.setTimeout,
      clearTimeout: timers.clearTimeout,
      logBreadcrumb: () => {},
      logError: () => {},
      maxRetryWindowMs: 5_000,
      backoffBaseMs: 1_000,
      backoffCapMs: 8_000,
      jitter: false,
    });

    machine.onStateChange(makeState("needs-auth"));
    await Promise.resolve();
    // Advance beyond window and notify again
    timers.advance(6_000);
    machine.onStateChange(makeState("needs-auth"));
    await Promise.resolve();
    expect(logoutCalls).toBe(1);
  });

  it("online event triggers reconnect when errored or disconnected", () => {
    let connectCalls = 0;
    const machine = new ConnectionStateMachine({
      connect: async () => {
        connectCalls++;
      },
      refreshAuth: async () => undefined,
      logout: async () => {},
      now: timers.now,
      setTimeout: timers.setTimeout,
      clearTimeout: timers.clearTimeout,
      logBreadcrumb: () => {},
      logError: () => {},
      maxRetryWindowMs: 10_000,
      backoffBaseMs: 1_000,
      backoffCapMs: 8_000,
      jitter: false,
    });

    machine.onStateChange(makeState("error"));
    machine.onOnline();
    expect(connectCalls).toBe(1);

    machine.onStateChange(makeState("connected"));
    machine.onOnline();
    // No extra connect when already connected
    expect(connectCalls).toBe(1);

    machine.onStateChange(makeState("disconnected"));
    machine.onOnline();
    expect(connectCalls).toBe(2);
  });
});
