"use client";

import { useEffect, useRef, useState } from "react";
import { edgesOf } from "@/lib/signature";
import { UndoIcon } from "../dashboard/icons";
import { round } from "./PictureButtons";

const TAKEN = [190, 60, 70];
const FAINTLY = 0.38;

// the part of the picture shown: the signature, with some room around it
function around(ink) {
  const { left, top, right, bottom } = edgesOf(ink);
  const room = Math.round(0.12 * Math.max(right - left, bottom - top)) + 8;
  const [x, y] = [Math.max(0, left - room), Math.max(0, top - room)];
  return { x, y, width: Math.min(ink.width, right + room) - x, height: Math.min(ink.height, bottom + room) - y };
}

// Puts right what was read wrongly in a signature: a brush that rubs ink out, or brings back what was
// taken out, which shows faintly in red. Each stroke goes to `onChange` once it's finished.
export default function TouchUp({ ink, onChange }) {
  const canvas = useRef(null);
  const stroke = useRef(null);
  const [first] = useState(ink);
  const [view] = useState(() => around(ink));
  const [back, setBack] = useState(false);
  const [brush, setBrush] = useState(16);
  const [before, setBefore] = useState([]);

  // draws a part of it: `signature` in its colour, and everything else that was in the picture faintly
  function draw(signature, left, top, wide, tall) {
    const image = new ImageData(wide, tall);
    for (let y = 0; y < tall; y++) {
      for (let x = 0; x < wide; x++) {
        const i = (y + top) * ink.width + x + left;
        image.data.set(signature[i] ? [...ink.colour, signature[i]] : [...TAKEN, FAINTLY * ink.all[i]], (y * wide + x) * 4);
      }
    }
    canvas.current.getContext("2d").putImageData(image, left - view.x, top - view.y);
  }

  useEffect(() => draw(ink.signature, view.x, view.y, view.width, view.height));

  const spotOf = (e) => {
    const box = canvas.current.getBoundingClientRect();
    const scale = view.width / box.width;
    return { x: view.x + (e.clientX - box.left) * scale, y: view.y + (e.clientY - box.top) * scale, radius: (brush / 2) * scale };
  };

  function rub(to) {
    const { at, signature } = stroke.current;
    const { radius } = to;
    const [left, top] = [Math.max(view.x, Math.floor(Math.min(at.x, to.x) - radius)), Math.max(view.y, Math.floor(Math.min(at.y, to.y) - radius))];
    const [right, bottom] = [Math.min(view.x + view.width, Math.ceil(Math.max(at.x, to.x) + radius) + 1), Math.min(view.y + view.height, Math.ceil(Math.max(at.y, to.y) + radius) + 1)];
    stroke.current.at = to;
    if (right <= left || bottom <= top) return;
    const [dx, dy] = [to.x - at.x, to.y - at.y];
    const long = dx * dx + dy * dy;
    for (let y = top; y < bottom; y++) {
      for (let x = left; x < right; x++) {
        const along = long ? Math.max(0, Math.min(1, ((x - at.x) * dx + (y - at.y) * dy) / long)) : 0;
        if (Math.hypot(x - at.x - along * dx, y - at.y - along * dy) > radius) continue;
        const i = y * ink.width + x;
        signature[i] = back ? Math.max(ink.all[i], first.signature[i]) : 0;
      }
    }
    draw(signature, left, top, right - left, bottom - top);
  }

  function finish() {
    if (!stroke.current) return;
    const { signature } = stroke.current;
    stroke.current = null;
    setBefore([...before.slice(-19), ink.signature]);
    onChange({ ...ink, signature });
  }

  const tool = "h-12 flex-1 rounded-full text-[14px] font-medium transition-colors duration-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink aria-pressed:bg-ink aria-pressed:text-white";
  const ring = `<svg xmlns="http://www.w3.org/2000/svg" width="${brush + 2}" height="${brush + 2}"><circle cx="${brush / 2 + 1}" cy="${brush / 2 + 1}" r="${brush / 2}" fill="none" stroke="white" stroke-width="2"/><circle cx="${brush / 2 + 1}" cy="${brush / 2 + 1}" r="${brush / 2}" fill="none" stroke="black"/></svg>`;
  return (
    <div>
      <canvas
        ref={canvas}
        width={view.width}
        height={view.height}
        role="img"
        aria-label="The signature, larger, with what was taken out of the picture shown faintly in red"
        style={{ cursor: `url('data:image/svg+xml,${encodeURIComponent(ring)}') ${brush / 2 + 1} ${brush / 2 + 1}, crosshair` }}
        className="mx-auto max-h-[46svh] max-w-full touch-none"
        onPointerDown={(e) => {
          if (e.button) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          stroke.current = { at: spotOf(e), signature: Uint8ClampedArray.from(ink.signature) };
          rub(spotOf(e));
        }}
        onPointerMove={(e) => stroke.current && rub(spotOf(e))}
        onPointerUp={finish}
        onPointerCancel={finish}
      />
      <div className="mt-4 flex gap-2">
        <div role="group" aria-label="Brush" className="flex min-w-0 flex-1 rounded-full ring-1 ring-ink/10">
          <button type="button" aria-pressed={!back} onClick={() => setBack(false)} className={tool}>
            Rub out
          </button>
          <button type="button" aria-pressed={back} onClick={() => setBack(true)} className={tool}>
            Bring back
          </button>
        </div>
        <button
          type="button"
          disabled={!before.length}
          aria-label="Undo"
          title="Undo"
          onClick={() => {
            onChange({ ...ink, signature: before.at(-1) });
            setBefore(before.slice(0, -1));
          }}
          className={round}
        >
          <UndoIcon className="size-5" />
        </button>
      </div>
      <label className="mt-4 flex items-center gap-4 text-[14px]">
        <span className="font-medium">Brush</span>
        <input type="range" min={4} max={60} step={2} value={brush} onChange={(e) => setBrush(Number(e.target.value))} className="min-w-0 flex-1 accent-ink" />
      </label>
    </div>
  );
}
