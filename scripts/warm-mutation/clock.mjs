// Virtual time for one world: a timer fires at once when nothing else is
// left to do, as tokio's paused clock does. Core reads the real clock in
// one place (ADR 0034), so a test that waits 2 s costs no time here.
const RealDate = Date;

/** Timers in the order of their time, then of their birth. */
export class Clock {
  constructor() {
    this.start = 1_790_000_000_000;
    this.now = this.start;
    this.last = 0;
    this.timers = new Map();
  }

  set = (run, ms, ...args) => this.add(run, ms, args, undefined);
  every = (run, ms, ...args) => this.add(run, ms, args, Math.max(1, Number(ms) || 0));
  clear = (timer) => {
    if (timer != null) this.timers.delete(typeof timer === "object" ? timer.id : Number(timer));
  };

  add(run, ms, args, period) {
    const id = ++this.last;
    const at = this.now + Math.max(1, Number(ms) || 0);
    const timer = { id, at, run, args, period, ref: () => timer, unref: () => timer };

    timer.hasRef = () => true;
    timer[Symbol.toPrimitive] = () => id;
    timer[Symbol.dispose] = () => this.clear(timer);

    this.timers.set(id, timer);
    return timer;
  }

  /** The timer that is due first. */
  next() {
    let first;
    for (const timer of this.timers.values()) {
      if (first === undefined || timer.at < first.at) first = timer;
    }
    return first;
  }

  fire(timer) {
    this.now = Math.max(this.now, timer.at);
    if (timer.period === undefined) this.timers.delete(timer.id);
    else timer.at = this.now + timer.period;
    timer.run(...timer.args);
  }
}

function dateOn(clock) {
  return class extends RealDate {
    constructor(...args) {
      super(...(args.length === 0 ? [clock.now] : args));
    }
    static now() {
      return clock.now;
    }
  };
}

function sleepOn(clock) {
  return (ms, value, options) =>
    new Promise((resolve, reject) => {
      const timer = clock.set(() => resolve(value), ms);
      options?.signal?.addEventListener("abort", () => {
        clock.clear(timer);
        reject(options.signal.reason);
      });
    });
}

/** `AbortSignal`, with a `timeout` on the clock. */
function signalOn(clock) {
  const timeout = (ms) => {
    const controller = new AbortController();
    const reason = new DOMException("The operation was aborted due to timeout", "TimeoutError");
    clock.set(() => controller.abort(reason), ms);
    return controller.signal;
  };
  return new Proxy(AbortSignal, {
    get(target, key) {
      if (key === "timeout") return timeout;
      const value = Reflect.get(target, key, target);
      return typeof value === "function" && key !== "prototype" ? value.bind(target) : value;
    },
  });
}

/** The globals that read or wait for time, on this clock. */
export function timeGlobals(clock) {
  return {
    setTimeout: clock.set,
    clearTimeout: clock.clear,
    setInterval: clock.every,
    clearInterval: clock.clear,
    setImmediate: (run, ...args) => clock.set(run, 0, ...args),
    clearImmediate: clock.clear,
    Date: dateOn(clock),
    performance: { timeOrigin: clock.start, now: () => clock.now - clock.start },
    AbortSignal: signalOn(clock),
  };
}

/** `node:timers/promises` on this clock. */
export function timersPromises(clock) {
  const sleep = sleepOn(clock);
  return {
    setTimeout: sleep,
    setImmediate: (value) => sleep(0, value),
    scheduler: { wait: sleep },
  };
}
