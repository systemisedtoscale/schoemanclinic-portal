"use client";

import * as React from "react";

import { Button } from "@/components/ui/button";

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const padded = `${base64url}${"=".repeat((4 - (base64url.length % 4)) % 4)}`.replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

type State = "checking" | "unsupported" | "not-set-up" | "off" | "on" | "blocked";

/**
 * Turns notifications on for this phone or computer: new team messages and tomorrow's list arrive
 * even with Clinic Hub closed. On an iPhone this only works once Clinic Hub is on the Home Screen.
 */
export function PushToggle({ publicKey }: { publicKey: string | null }) {
  const [state, setState] = React.useState<State>("checking");
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);

  React.useEffect(() => {
    let live = true;
    (async () => {
      if (!publicKey) {
        if (live) setState("not-set-up");
        return;
      }
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        if (live) setState("unsupported");
        return;
      }
      if (Notification.permission === "denied") {
        if (live) setState("blocked");
        return;
      }
      const registration = await navigator.serviceWorker.register("/sw.js");
      const existing = await registration.pushManager.getSubscription();
      if (live) setState(existing ? "on" : "off");
    })().catch(() => live && setState("unsupported"));
    return () => {
      live = false;
    };
  }, [publicKey]);

  async function turnOn() {
    if (!publicKey) return;
    setBusy(true);
    setMessage(null);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setState(permission === "denied" ? "blocked" : "off");
        return;
      }
      const registration = await navigator.serviceWorker.register("/sw.js");
      const subscription = (await registration.pushManager.getSubscription()) ?? (await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }));
      const response = await fetch("/api/clinic/push/subscription", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: subscription.endpoint }) });
      if (!response.ok) throw new Error();
      setState("on");
      setMessage("Notifications are on for this device.");
    } catch {
      setMessage("Notifications could not be turned on for this device.");
    } finally {
      setBusy(false);
    }
  }

  async function turnOff() {
    setBusy(true);
    setMessage(null);
    try {
      const registration = await navigator.serviceWorker.register("/sw.js");
      const subscription = await registration.pushManager.getSubscription();
      if (subscription) {
        await fetch("/api/clinic/push/subscription", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: subscription.endpoint }) });
        await subscription.unsubscribe();
      }
      setState("off");
      setMessage("Notifications are off for this device.");
    } catch {
      setMessage("Notifications could not be turned off for this device.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="type-small text-content-muted">
        New team messages and your appointments for the next day, even when Clinic Hub is closed. The notification only says there is something new: the detail stays in Clinic Hub.
      </p>
      {state === "checking" ? null : state === "not-set-up" ? (
        <p className="type-small text-content-muted">Notifications on devices are not set up yet.</p>
      ) : state === "unsupported" ? (
        <p className="type-small text-content-muted">
          This browser cannot show notifications. On an iPhone or iPad, first add Clinic Hub to your Home Screen: tap Share, then Add to Home Screen. Open it from there and come back to this page.
        </p>
      ) : state === "blocked" ? (
        <p className="type-small text-content-muted">Notifications are blocked for Clinic Hub in this browser&apos;s settings. Allow them there, then come back.</p>
      ) : state === "on" ? (
        <div>
          <Button type="button" variant="outline" size="sm" loading={busy} onClick={turnOff}>
            Turn off on this device
          </Button>
        </div>
      ) : (
        <div>
          <Button type="button" size="sm" loading={busy} onClick={turnOn}>
            Turn on for this device
          </Button>
        </div>
      )}
      <p className="type-small" role="status">
        {message ?? ""}
      </p>
    </div>
  );
}
