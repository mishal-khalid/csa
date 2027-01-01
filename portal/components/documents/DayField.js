"use client";

import { useRef, useState } from "react";
import { ChevronDownIcon } from "../dashboard/icons";
import { field as look, today } from "./documents";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const pad = (n) => String(n).padStart(2, "0");
const isoOf = (year, month, day) => `${year}-${pad(month)}-${pad(day)}`;
const daysIn = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate();
export const longDate = (iso) => {
  const [year, month, day] = iso.split("-").map(Number);
  return `${day} ${MONTHS[month - 1]} ${year}`;
};

// "2 Jan 2027", "2 January", "02/01/2027" or "2027-01-02", or null
function dayFrom(text, now) {
  const words = text.trim().toLowerCase();
  const iso = /^(20\d\d)-(\d{1,2})-(\d{1,2})$/.exec(words);
  const short = /^(\d{1,2})[/. -](\d{1,2})(?:[/. -](20\d\d))?$/.exec(words);
  const long = /^(\d{1,2})(?:st|nd|rd|th)? ([a-z]{3,})(?:,? (20\d\d))?$/.exec(words);
  const month = long && MONTHS.findIndex((name) => name.toLowerCase().startsWith(long[2])) + 1;
  const [y, m, d] = iso ? [iso[1], iso[2], iso[3]] : short ? [short[3] ?? now.slice(0, 4), short[2], short[1]] : month ? [long[3] ?? now.slice(0, 4), month, long[1]] : [];
  return y && m >= 1 && m <= 12 && d >= 1 && d <= daysIn(Number(y), Number(m)) ? isoOf(y, Number(m), Number(d)) : null;
}

// A day, typed or picked from a calendar. `value` is "2027-01-02", or null for none yet.
export default function DayField({ id, label, value, onChange }) {
  const now = today();
  const box = useRef(null);
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState(null);
  const [wrong, setWrong] = useState(false);
  const [at, setAt] = useState(null);
  const [year, month] = at ?? (value ?? now).split("-").map(Number);
  const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();

  const close = () => {
    setOpen(false);
    setAt(null);
  };
  const turn = (by) => setAt([year + Math.floor((month - 1 + by) / 12), ((month - 1 + by + 12) % 12) + 1]);
  function pick(day) {
    setTyped(null);
    setWrong(false);
    close();
    if (day !== value) onChange(day);
  }
  function settle() {
    if (typed === null) return close();
    const day = typed.trim() ? dayFrom(typed, now) : value;
    if (day) pick(day);
    else {
      setWrong(true);
      close();
    }
  }

  const arrow = "grid size-9 place-items-center rounded-full text-ink/50 transition-colors duration-150 hover:bg-white hover:text-ink";
  return (
    <div ref={box} className="relative" onBlur={(e) => !box.current?.contains(e.relatedTarget) && settle()}>
      <input
        id={id}
        aria-label={label}
        aria-invalid={wrong || undefined}
        autoComplete="off"
        placeholder="e.g. 2 January 2027"
        value={typed ?? (value ? longDate(value) : "")}
        onFocus={(e) => {
          e.target.select();
          setOpen(true);
        }}
        onClick={() => setOpen(true)}
        onChange={(e) => {
          setTyped(e.target.value);
          setWrong(false);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            settle();
          } else if (e.key === "Escape" && open) {
            e.preventDefault();
            e.stopPropagation();
            setTyped(null);
            close();
          }
        }}
        className={look}
      />
      {wrong && <p className="mt-1.5 text-[13px] leading-5 text-maroon">Write it like 2 January 2027.</p>}
      {open && (
        <div role="dialog" aria-label="Choose a day" onMouseDown={(e) => e.preventDefault()} className="absolute left-0 top-[3.25rem] z-20 w-[18.5rem] rounded-[22px] border border-white/70 bg-neutral-100/95 p-3 shadow-[0_24px_80px_rgba(11,11,12,0.18)] backdrop-blur-xl">
          <div className="flex items-center justify-between pl-2.5">
            <p className="text-[15px] font-medium">
              {MONTHS[month - 1]} {year}
            </p>
            <span className="flex">
              <button type="button" tabIndex={-1} aria-label="The month before" onClick={() => turn(-1)} className={arrow}>
                <ChevronDownIcon className="size-5 rotate-90" />
              </button>
              <button type="button" tabIndex={-1} aria-label="The next month" onClick={() => turn(1)} className={arrow}>
                <ChevronDownIcon className="size-5 -rotate-90" />
              </button>
            </span>
          </div>
          <div className="mt-1 grid grid-cols-7 justify-items-center text-[14px] tabular-nums">
            {["S", "M", "T", "W", "T", "F", "S"].map((name, i) => (
              <span key={i} aria-hidden="true" className="grid h-7 place-items-center text-[12px] text-ink/45">
                {name}
              </span>
            ))}
            {Array.from({ length: daysIn(year, month) }, (_, i) => {
              const day = isoOf(year, month, i + 1);
              return (
                <button
                  key={day}
                  type="button"
                  tabIndex={-1}
                  aria-label={longDate(day)}
                  aria-pressed={day === value}
                  onClick={() => pick(day)}
                  style={i === 0 ? { gridColumnStart: first + 1 } : undefined}
                  className={`grid size-9 place-items-center rounded-full transition-colors duration-150 ${day === value ? "bg-ink font-medium text-white" : day === now ? "font-semibold ring-1 ring-ink/25 ring-inset hover:bg-white" : "hover:bg-white"}`}
                >
                  {i + 1}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
