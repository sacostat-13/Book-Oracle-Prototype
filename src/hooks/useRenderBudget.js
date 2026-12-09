// src/hooks/useRenderBudget.js — v0.79
// First paint of a long list draws only `initial` rows; the rest render right
// after, as a low-priority update. On a 300-book shelf the page appears in
// roughly a third of the time and is complete a moment later, before a reader
// could scroll to where the remainder begins.
import { useEffect, useState, startTransition } from 'react';

export function useRenderBudget(initial = 40) {
  const [budget, setBudget] = useState(initial);
  useEffect(() => {
    if (budget === Infinity) return undefined;
    const id = requestAnimationFrame(() => startTransition(() => setBudget(Infinity)));
    return () => cancelAnimationFrame(id);
  }, [budget]);
  return budget;
}
