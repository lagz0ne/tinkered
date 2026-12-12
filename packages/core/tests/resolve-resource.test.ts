import { expect, test } from "vite-plus/test";

import { createScope, namespace, resource } from "@/index";

test("a settled async resource still resolves to a promise, with or without a kept controller", async () => {
  let builds = 0;
  const slow = resource({ label: "slow", factory: async () => ({ build: ++builds }) });
  const scope = createScope();

  const value = await scope.resolve(slow);
  const settled = scope.resolve(slow);
  expect(settled).toBeInstanceOf(Promise);
  expect(await settled).toBe(value);

  const kept = scope.controller(slow);
  expect(scope.resolve(slow)).toBe(kept.resolve());
  expect(builds).toBe(1);

  return scope.close();
});

test("a namespaced session resolves its own async bucket, before and after a kept controller", async () => {
  const a = namespace();
  const b = namespace();
  let builds = 0;
  const client = resource({
    label: "client",
    target: "session",
    factory: async () => ({ build: ++builds }),
  });
  const scope = createScope();
  const inA = scope.createSession({ ns: a });
  const inB = scope.createSession({ ns: b });

  const fromA = await inA.resolve(client);
  const fromB = await inB.resolve(client);
  expect(fromB).not.toBe(fromA);

  const settled = inA.resolve(client);
  expect(settled).toBeInstanceOf(Promise);
  expect(await settled).toBe(fromA);

  expect(inA.resolve(client)).toBe(inA.controller(client).resolve());
  expect(builds).toBe(2);

  return scope.close();
});

test("a fulfilled async build marks its promise fulfilled with the value, and resolve keeps that promise", async () => {
  let open!: (value: { n: number }) => void;
  const gate = new Promise<{ n: number }>((resolve) => {
    open = resolve;
  });
  const slow = resource({ label: "slow", factory: () => gate });
  const scope = createScope();
  const first = scope.resolve(slow);
  expect(first).not.toHaveProperty("status");

  open({ n: 1 });
  const value = await first;

  expect(first).toHaveProperty("status", "fulfilled");
  expect(first).toHaveProperty("value", value);
  expect(scope.resolve(slow)).toBe(first);
  return scope.close();
});

test("a rejected async build marks its promise rejected with the reason, and resolve keeps that promise", async () => {
  const failure = new Error("build-boom");
  const bad = resource({ label: "bad", factory: () => Promise.reject(failure) });
  const scope = createScope();
  const first = scope.resolve(bad);

  await expect(first).rejects.toBe(failure);

  expect(first).toHaveProperty("status", "rejected");
  expect(first).toHaveProperty("reason", failure);
  expect(scope.resolve(bad)).toBe(first);
  return scope.close();
});

test("a released resource builds a new promise with no status until that build settles", async () => {
  let builds = 0;
  const slow = resource({ label: "slow", factory: async () => ({ build: ++builds }) });
  const scope = createScope();
  const first = scope.resolve(slow);
  await first;
  scope.release(slow);

  const second = scope.resolve(slow);
  expect(second).not.toBe(first);
  expect(second).not.toHaveProperty("status");

  expect(await second).toEqual({ build: 2 });
  expect(second).toHaveProperty("status", "fulfilled");
  return scope.close();
});

test("a build that a newer build replaced still marks its own promise when it settles", async () => {
  let openOld!: (value: string) => void;
  const old = new Promise<string>((resolve) => {
    openOld = resolve;
  });
  let openNew!: (value: string) => void;
  const fresh = new Promise<string>((resolve) => {
    openNew = resolve;
  });
  let builds = 0;
  const slow = resource({
    label: "slow",
    factory: () => {
      builds += 1;
      return builds === 1 ? old : fresh;
    },
  });
  const scope = createScope();
  const first = scope.resolve(slow);
  scope.release(slow);
  const second = scope.resolve(slow);

  openOld("stale");
  await first;

  expect(first).toHaveProperty("status", "fulfilled");
  expect(first).toHaveProperty("value", "stale");
  expect(scope.resolve(slow)).toBe(second);
  expect(second).not.toHaveProperty("status");
  openNew("fresh");
  return scope.close();
});

test("a build that settles after its scope closed still marks its promise", async () => {
  let open!: (value: string) => void;
  const gate = new Promise<string>((resolve) => {
    open = resolve;
  });
  const slow = resource({ label: "slow", factory: () => gate });
  const scope = createScope();
  const first = scope.resolve(slow);
  const closing = scope.close();

  open("late");
  await closing;

  expect(first).toHaveProperty("status", "fulfilled");
  expect(first).toHaveProperty("value", "late");
});
