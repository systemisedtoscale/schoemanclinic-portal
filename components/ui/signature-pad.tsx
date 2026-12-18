"use client";

import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";

/**
 * A box to sign in with a finger, stylus or mouse. The drawing goes with the form as a PNG in a hidden input
 * named `name`; it is empty until something is drawn. The ink is the content colour, read from the design tokens.
 * For anyone who cannot draw (keyboard or screen reader), "Sign with my typed name" writes the name typed in the
 * field `typedNameFrom` into the box in a handwriting style, and that is the signature.
 */
export function SignaturePad({ name, label, describedBy, typedNameFrom }: { name: string; label: string; describedBy?: string; typedNameFrom?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [value, setValue] = useState("");

  // Size the drawing surface to the box as shown, at the screen's pixel density, so the line stays sharp.
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    el.width = Math.round(el.clientWidth * ratio);
    el.height = Math.round(el.clientHeight * ratio);
    const ctx = el.getContext("2d");
    if (!ctx) return;
    ctx.scale(ratio, ratio);
    ctx.lineWidth = 2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = getComputedStyle(el).color;
  }, []);

  function point(event: React.PointerEvent<HTMLCanvasElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  }

  function start(event: React.PointerEvent<HTMLCanvasElement>) {
    const ctx = event.currentTarget.getContext("2d");
    if (!ctx) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drawing.current = true;
    const { x, y } = point(event);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 0.1, y + 0.1);
    ctx.stroke();
  }

  function move(event: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawing.current) return;
    const ctx = event.currentTarget.getContext("2d");
    if (!ctx) return;
    const { x, y } = point(event);
    ctx.lineTo(x, y);
    ctx.stroke();
  }

  function end(event: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawing.current) return;
    drawing.current = false;
    setValue(event.currentTarget.toDataURL("image/png"));
  }

  function signWithTypedName() {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    const typed = typedNameFrom ? (document.getElementById(typedNameFrom) as HTMLInputElement | null)?.value.trim() : "";
    if (!el || !ctx || !typed) {
      document.getElementById(typedNameFrom ?? "")?.focus();
      return;
    }
    clear();
    ctx.save();
    ctx.font = `italic 32px "Brush Script MT", "Segoe Script", cursive`;
    ctx.fillStyle = getComputedStyle(el).color;
    ctx.textBaseline = "middle";
    ctx.fillText(typed, 16, el.clientHeight / 2, el.clientWidth - 32);
    ctx.restore();
    setValue(el.toDataURL("image/png"));
  }

  function clear() {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, el.width, el.height);
    ctx.restore();
    setValue("");
  }

  return (
    <div className="flex flex-col gap-2">
      <canvas
        ref={canvas}
        aria-hidden
        title={label}
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
        className="h-40 w-full touch-none rounded-control border border-surface-border bg-surface-raised text-content"
      />
      <input type="hidden" name={name} value={value} />
      <div className="flex flex-wrap items-center gap-3" role="group" aria-label={label} aria-describedby={describedBy}>
        {typedNameFrom ? (
          <Button type="button" variant="ghost" size="sm" onClick={signWithTypedName}>
            Sign with my typed name
          </Button>
        ) : null}
        <Button type="button" variant="ghost" size="sm" onClick={clear}>
          Clear signature
        </Button>
        <span className="type-small text-content-muted" aria-live="polite">
          {value ? "Signed" : "Not signed yet"}
        </span>
      </div>
    </div>
  );
}
