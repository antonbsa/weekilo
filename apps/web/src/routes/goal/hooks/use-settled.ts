import { useEffect, useState } from "react"

/** The value once it has stayed the same for `delayMs`; pass a memoized one, since a new object starts the wait again. */
export function useSettled<Value>(value: Value, delayMs: number): Value {
  const [settled, setSettled] = useState(value)

  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), delayMs)

    return () => window.clearTimeout(timer)
  }, [delayMs, value])

  return settled
}
