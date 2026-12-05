"use client";

import * as React from "react";

import { UNREAD_POLL_MS } from "@/lib/messages/constants";

/*
 * The Team messages unread count, kept up to date without reloading the page. One check every half
 * minute while the tab is in view, however many navigations (the sidebar and the small-screen menu)
 * show it. Until the first answer the count drawn on the server stands.
 */

let count: number | null = null;
let timer: number | undefined;
let asking = false;
const listeners = new Set<() => void>();

async function check() {
  if (asking || document.visibilityState !== "visible") return;
  asking = true;
  try {
    const response = await fetch("/api/clinic/messages/unread", { cache: "no-store" });
    if (!response.ok) return;
    const body: unknown = await response.json();
    const next = body && typeof body === "object" ? (body as { count?: unknown }).count : undefined;
    if (typeof next === "number" && next !== count) {
      count = next;
      for (const listener of listeners) listener();
    }
  } catch {
    // A dropped request is tried again on the next tick.
  } finally {
    asking = false;
  }
}

function onVisible() {
  if (document.visibilityState === "visible") void check();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) {
    timer = window.setInterval(() => void check(), UNREAD_POLL_MS);
    document.addEventListener("visibilitychange", onVisible);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    }
  };
}

function subscribeNothing() {
  return () => {};
}

/** Asks again now, for instance after moving to another page. */
export function refreshMessageCount() {
  void check();
}

/** The live count for the clinic's navigation, or null until known (and always null when not enabled). */
export function useLiveMessageCount(enabled: boolean): number | null {
  const value = React.useSyncExternalStore(
    enabled ? subscribe : subscribeNothing,
    () => count,
    () => null,
  );
  return enabled ? value : null;
}
