"use client";

import * as React from "react";

import { cn } from "@/lib/utils";

export type RecordTab = { key: string; label: string; content: React.ReactNode };

/**
 * The patient record in tabs, as in Dr Schoeman's prototype. Every tab is rendered on the server and
 * only shown or hidden here, so nothing is fetched again when switching. The open tab is kept in the
 * address (?tab=), and a link to a section (#write-note, #bloods) opens the tab that holds it.
 */
export function RecordTabs({ tabs, initial }: { tabs: RecordTab[]; initial: string }) {
  const keys = tabs.map((t) => t.key);
  const [active, setActive] = React.useState(keys.includes(initial) ? initial : keys[0]!);
  const listRef = React.useRef<HTMLDivElement>(null);

  const choose = React.useCallback((key: string) => {
    setActive(key);
    const url = new URL(window.location.href);
    url.searchParams.set("tab", key);
    url.hash = "";
    window.history.replaceState(null, "", url);
  }, []);

  // A link to a section inside another tab opens that tab, then scrolls to the section.
  React.useEffect(() => {
    const follow = () => {
      let id = "";
      try {
        id = decodeURIComponent(window.location.hash.slice(1));
      } catch {
        return;
      }
      if (!id) return;
      const target = document.getElementById(id);
      const panel = target?.closest<HTMLElement>("[data-record-tab]");
      if (!target || !panel) return;
      setActive(panel.dataset.recordTab!);
      window.setTimeout(() => target.scrollIntoView({ block: "start" }), 0);
    };
    follow();
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, [initial]);

  // A link to this page with another ?tab= (the header's buttons) opens that tab.
  const [seen, setSeen] = React.useState(initial);
  if (initial !== seen) {
    setSeen(initial);
    if (keys.includes(initial)) setActive(initial);
  }

  // The chosen tab is kept in view in the scrolling row (a later tab chosen by the address, say).
  React.useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`#record-tab-${active}`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    const i = keys.indexOf(active);
    const next = e.key === "ArrowRight" ? keys[(i + 1) % keys.length] : e.key === "ArrowLeft" ? keys[(i - 1 + keys.length) % keys.length] : e.key === "Home" ? keys[0] : e.key === "End" ? keys[keys.length - 1] : null;
    if (!next) return;
    e.preventDefault();
    choose(next);
    listRef.current?.querySelector<HTMLButtonElement>(`#record-tab-${next}`)?.focus();
  };

  return (
    <div className="flex flex-col gap-6">
      <div ref={listRef} role="tablist" aria-label="Parts of the record" onKeyDown={onKeyDown} className="flex gap-5 overflow-x-auto border-b border-surface-border px-1 pt-1">
        {tabs.map((t) => {
          const on = t.key === active;
          return (
            <button
              key={t.key}
              id={`record-tab-${t.key}`}
              type="button"
              role="tab"
              aria-selected={on}
              aria-controls={`record-panel-${t.key}`}
              tabIndex={on ? 0 : -1}
              onClick={() => choose(t.key)}
              className={cn(
                "type-button-label -mb-px shrink-0 cursor-pointer border-b-2 px-0.5 py-2.5 whitespace-nowrap transition-colors duration-150 ease-out",
                on ? "border-secondary text-content" : "border-transparent text-content-muted hover:text-content",
              )}
            >
              {t.label}
            </button>
          );
        })}
      </div>
      {tabs.map((t) => (
        <div key={t.key} id={`record-panel-${t.key}`} role="tabpanel" aria-labelledby={`record-tab-${t.key}`} data-record-tab={t.key} tabIndex={0} hidden={t.key !== active}>
          {t.content}
        </div>
      ))}
    </div>
  );
}
