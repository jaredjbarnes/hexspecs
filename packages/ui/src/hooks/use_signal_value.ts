// @j13b/state 0.2.x no longer ships React bindings, so this mirrors the
// 0.1.x `useSignalValue` hook: subscribe for the component's lifetime and
// re-render on every new value.
import type { IBroadcast } from "@j13b/state";
import { useLayoutEffect, useReducer, useRef } from "react";

export function useSignalValue<T>(broadcast: IBroadcast<T>): T {
  const [, update] = useReducer((n: number) => n + 1, 0);
  const versionRef = useRef(broadcast.version);

  useLayoutEffect(() => {
    const subscription = broadcast.subscribe(() => update());
    if (versionRef.current !== broadcast.version) update();
    return () => subscription.unsubscribe();
  }, [broadcast]);

  return broadcast.get();
}
