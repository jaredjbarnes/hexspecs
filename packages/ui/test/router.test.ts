import { Signal } from "@j13b/state";
import { describe, expect, test } from "vitest";
import { fromHash, type HistoryLike, type Place, Router, toHash } from "../src/presenters/router";

const places: Place[] = [
  { mode: "view", scope: null, selection: null, flow: null },
  { mode: "view", scope: "Agent.Chat", selection: { kind: "system", system: "Agent.Chat" }, flow: null },
  { mode: "edit", scope: "Agent.Chat.Shell", selection: { kind: "port", system: "Agent.Chat.Shell", port: "Exec" }, flow: null },
  {
    mode: "view",
    scope: "Agent.Chat.Loop",
    selection: { kind: "member", system: "Agent.Chat.Loop", category: "method", name: "run" },
    flow: { system: "Agent.Chat.Loop", category: "method", member: "run", diagram: { kind: "behavior", index: 0 } },
  },
  {
    mode: "view",
    scope: "Agent.Chat.Loop",
    selection: { kind: "member", system: "Agent.Chat.Loop", category: "event", name: "Stopped" },
    flow: { system: "Agent.Chat.Loop", category: "event", member: "Stopped", diagram: { kind: "fanout", system: "Agent.Chat.Loop", event: "Stopped" } },
  },
];

describe("place ↔ hash", () => {
  test("every place round-trips", () => {
    for (const p of places) expect(fromHash(toHash(p))).toEqual(p);
  });
  test("hashes are readable", () => {
    expect(toHash(places[3])).toBe("#/view/Agent.Chat.Loop?member=method%3Arun&diagram=behavior%3A0");
    expect(fromHash("#/nonsense")).toBeNull();
  });
});

function fakeHistory() {
  const stack = ["#/view"];
  let at = 0;
  let pop: () => void = () => {};
  const history: HistoryLike = {
    current: () => stack[at],
    push: (h) => {
      stack.splice(at + 1);
      stack.push(h);
      at++;
    },
    replace: (h) => {
      stack[at] = h;
    },
    onPop: (cb) => {
      pop = cb;
      return () => {};
    },
  };
  const back = () => {
    at--;
    pop();
  };
  return { history, stack, back, length: () => stack.length };
}

describe("router", () => {
  test("drilling in adds history; picking cells on one level does not; back restores", async () => {
    const place = new Signal<Place>(places[0]);
    const { history, back, length } = fakeHistory();
    const router = new Router(() => place.get(), (p) => place.set(p), [place.broadcast], history);
    router.start();
    const tick = () => new Promise((r) => setTimeout(r, 0));

    place.set(places[1]);
    await tick();
    expect(length()).toBe(2);
    place.set({ ...places[1], selection: { kind: "port", system: "Agent.Chat", port: "Input" } });
    await tick();
    expect(length()).toBe(2); // same level: replaced, not pushed
    place.set(places[3]);
    await tick();
    expect(length()).toBe(3);

    back();
    expect(place.get().scope).toBe("Agent.Chat");
    expect(place.get().selection).toEqual({ kind: "port", system: "Agent.Chat", port: "Input" });
    router.dispose();
  });
});
