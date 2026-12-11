/*
 * Clinic Hub's service worker: push notifications only. A push carries no content; on receiving one
 * the worker asks Clinic Hub (with the person's own sign-in) what is new and shows that. Choosing the
 * notification opens Clinic Hub at the right page. Nothing is cached.
 */
self.addEventListener("push", (event) => {
  event.waitUntil(
    (async () => {
      let message = { title: "Clinic Hub", body: "There is something new for you.", link: "/clinic" };
      try {
        const response = await fetch("/api/clinic/push/latest", { credentials: "same-origin", cache: "no-store" });
        if (response.ok) message = await response.json();
      } catch {
        // Signed out or offline: the plain message still tells them to look.
      }
      const link = typeof message.link === "string" && /^\/(?![/\\])/.test(message.link) ? message.link : "/clinic";
      await self.registration.showNotification(message.title || "Clinic Hub", {
        body: message.body || "",
        icon: "/brand/icon-192.png",
        badge: "/brand/icon-192.png",
        data: { link },
        tag: link,
      });
    })(),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const link = (event.notification.data && event.notification.data.link) || "/clinic";
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of windows) {
        if (new URL(client.url).origin === self.location.origin) {
          await client.focus();
          return client.navigate(link);
        }
      }
      return self.clients.openWindow(link);
    })(),
  );
});
