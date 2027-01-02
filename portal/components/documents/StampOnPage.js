"use client";

import { useEffect, useRef, useState } from "react";

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const tidy = (value) => Math.round(value * 100) / 100;
// −180 to 180, and straight when it's nearly so
const turned = (angle, step) => {
  const whole = ((((step ? Math.round(angle / step) * step : angle) + 180) % 360) + 360) % 360 - 180;
  const straight = Math.round(whole / 90) * 90;
  return Math.round(Math.abs(whole - straight) < 3 ? (straight === -180 ? 180 : straight) : whole);
};

// The page under the pointer, and the pointer's place on it in millimetres
function pageAt(x, y, sheet) {
  const sheets = [...document.querySelectorAll("[data-sheet]")];
  const over = sheets.find((one) => {
    const box = one.getBoundingClientRect();
    return y >= box.top && y <= box.bottom;
  });
  const page = over ?? sheets.find((one) => Number(one.dataset.sheet) === sheet);
  const box = page.getBoundingClientRect();
  const millimetres = Number(page.dataset.millimetres);
  const scale = millimetres / box.width;
  return { page: Number(page.dataset.sheet), x: (x - box.left) * scale, y: (y - box.top) * scale, wide: millimetres, tall: box.height * scale };
}

// The stamp moved to another page, to the same place on it, or as near as that page is large
export function onPage(stamp, number) {
  const sheet = document.querySelector(`[data-sheet="${number}"]`);
  const wide = Number(sheet?.dataset.millimetres);
  const place = wide ? { x: Math.min(stamp.x, wide), y: Math.min(stamp.y, (wide * sheet.offsetHeight) / sheet.offsetWidth) } : {};
  return { ...stamp, auto: false, page: number, ...place };
}

// Brings a stamp into view, where the pages are beside what's being pressed rather than above it.
export function show(id) {
  if (!window.matchMedia("(min-width: 64rem)").matches) return;
  document.querySelector(`[data-stamp="${id}"]`)?.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}

// What a stamp does while it's held: where it is under the pointer, until it's let go of. `held` is null
// when none is. A stamp is { id, page, x, y, width, angle, … }, measured as documents/stamping.ts does.
export function useHeldStamp(onPlace) {
  const [held, setHeld] = useState(null);
  const stop = useRef(null);
  useEffect(() => () => stop.current?.(), []);

  function follow(event, next) {
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.closest("[data-stamp]")?.focus();
    let last = null;
    const move = (e) => {
      last = next(e);
      setHeld(last);
    };
    const end = (e) => {
      stop.current();
      setHeld(null);
      if (last && e.type !== "pointercancel") onPlace(last);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    stop.current = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
    };
  }

  // dragged from wherever it was taken hold of, onto another page too
  function drag(event, stamp) {
    const from = pageAt(event.clientX, event.clientY, stamp.page);
    const grip = { x: from.x - stamp.x, y: from.y - stamp.y };
    follow(event, (e) => {
      const at = pageAt(e.clientX, e.clientY, stamp.page);
      return { ...stamp, auto: false, page: at.page, x: tidy(clamp(at.x - grip.x, 0, at.wide)), y: tidy(clamp(at.y - grip.y, 0, at.tall)) };
    });
  }
  // turned around its middle; with Shift, by 15° at a time
  function turn(event, stamp) {
    const box = event.currentTarget.closest("[data-stamp]").getBoundingClientRect();
    const [cx, cy] = [box.left + box.width / 2, box.top + box.height / 2];
    follow(event, (e) => ({ ...stamp, angle: turned((Math.atan2(e.clientX - cx, cy - e.clientY) * 180) / Math.PI, e.shiftKey ? 15 : 0) }));
  }
  function key(event, stamp) {
    const step = event.shiftKey ? 5 : 1;
    const by = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key];
    const spin = { "[": -1, "]": 1, "{": -15, "}": 15 }[event.key];
    if (by) onPlace({ ...stamp, auto: false, x: tidy(Math.max(0, stamp.x + by[0])), y: tidy(Math.max(0, stamp.y + by[1])) });
    else if (spin) onPlace({ ...stamp, angle: turned(stamp.angle + spin) === stamp.angle ? stamp.angle + spin * 4 : turned(stamp.angle + spin) });
    else return;
    event.preventDefault();
  }
  return { held, drag, turn, key };
}

// A stamp on a page of the document, as it will be pressed on: dragged by its middle and turned by the
// handle over it. The arrow keys move it, [ and ] turn it, and Delete takes it off. The `chosen` one is on
// top, so that its handle can be reached where stamps are close together.
export default function StampOnPage({ stamp, src, ratio, millimetres, pageRatio, name, chosen, held, holding, onChoose, onRemove, still }) {
  const { id, x, y, width, angle } = stamp;
  return (
    <div
      data-stamp={id}
      role="group"
      tabIndex={still ? -1 : 0}
      aria-label={`Stamp of ${name}. The arrow keys move it, the square brackets turn it, and Delete takes it off.`}
      onFocus={onChoose}
      onPointerDown={still ? undefined : (e) => holding.drag(e, stamp)}
      onKeyDown={
        still
          ? undefined
          : (e) => {
              if (e.key !== "Delete" && e.key !== "Backspace") return holding.key(e, stamp);
              e.preventDefault();
              onRemove();
            }
      }
      style={{
        left: `${((x - width / 2) / millimetres) * 100}%`,
        top: `${((y - (width * ratio) / 2) / (millimetres * pageRatio)) * 100}%`,
        width: `${(width / millimetres) * 100}%`,
        aspectRatio: `1 / ${ratio}`,
        transform: `rotate(${angle}deg)`,
        mixBlendMode: "multiply",
      }}
      className={`group absolute ${chosen ? "z-20" : "z-10"} touch-none select-none outline-none ${still ? "" : held ? "cursor-grabbing" : "cursor-grab"}`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- from memory, nothing to optimise */}
      <img src={src} alt="" draggable={false} className="pointer-events-none size-full" />
      {!still && (
        <>
          <span aria-hidden="true" className={`pointer-events-none absolute -inset-1.5 rounded-lg border-[1.5px] border-dashed transition-colors duration-200 ${held ? "border-ink/60" : "border-transparent group-hover:border-ink/40 group-focus-visible:border-ink"}`} />
          <span
            onPointerDown={(e) => holding.turn(e, stamp)}
            title="Turn"
            className={`absolute -top-10 left-1/2 grid size-8 -translate-x-1/2 cursor-grab touch-none place-items-center rounded-full bg-ink text-white transition-opacity duration-200 [@media(pointer:coarse)]:opacity-100 ${held ? "opacity-100" : "opacity-0 group-hover:opacity-100 group-focus:opacity-100"}`}
          >
            {/* room between the stamp and the handle, so that the pointer can get there */}
            <span aria-hidden="true" className="absolute inset-x-0 top-full h-4" />
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="size-4">
              <path d="M15.5 10a5.5 5.5 0 1 1-1.9-4.15M14 2.75v3.3h-3.3" />
            </svg>
          </span>
        </>
      )}
    </div>
  );
}
