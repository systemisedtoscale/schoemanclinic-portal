"use client";

import { useEffect, useRef } from "react";

/**
 * Keeps a select showing its value. React resets a form after every action, which puts a controlled
 * select back to its first option while the state behind it stays. Send the value in a hidden input,
 * and put this ref on the select.
 */
export function useKeptSelect(value: string) {
  const ref = useRef<HTMLSelectElement>(null);
  useEffect(() => {
    const select = ref.current;
    const form = select?.form;
    if (!select || !form) return;
    // The event comes just before the reset, so the value is put back just after it.
    const keep = () => queueMicrotask(() => (select.value = value));
    form.addEventListener("reset", keep);
    return () => form.removeEventListener("reset", keep);
  }, [value]);
  return ref;
}
