"use client";

import { useId, useRef, useState } from "react";
import { ChevronDownIcon } from "../dashboard/icons";
import { field as look } from "./documents";

const key = (text) => text.toLowerCase().replace(/[’']/g, "'").trim();

// A field with a list under it: type to narrow the list down, pick from it, or keep something new that's
// been typed. `options` are names; `onChange` gets the name. `fresh(name)` says what's under a new one.
export default function Combo({ id, label, value, options, onChange, placeholder, fresh, invalid }) {
  const [open, setOpen] = useState(false);
  // what's being typed; null while the field says its value
  const [typed, setTyped] = useState(null);
  const [at, setAt] = useState(-1);
  const box = useRef(null);
  const listId = useId();
  const words = typed === null ? "" : key(typed);
  const shown = options.filter((name) => key(name).includes(words)).sort((a, b) => Number(key(b).startsWith(words)) - Number(key(a).startsWith(words)));
  const exact = typed === null || options.some((name) => key(name) === words);

  function pick(name) {
    setTyped(null);
    setOpen(false);
    setAt(-1);
    if (name !== value) onChange(name);
  }
  // what was typed counts once the field is left: the one in the list by that name, or a new one
  function settle() {
    if (typed === null) return setOpen(false);
    const name = typed.replace(/\s+/g, " ").trim();
    pick(name ? (options.find((one) => key(one) === key(name)) ?? name) : value);
  }

  return (
    <div ref={box} className="relative" onBlur={(e) => !box.current?.contains(e.relatedTarget) && settle()}>
      <input
        id={id}
        role="combobox"
        aria-label={label}
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={at >= 0 ? `${listId}-${at}` : undefined}
        aria-invalid={invalid || undefined}
        autoComplete="off"
        spellCheck={false}
        placeholder={placeholder}
        value={typed ?? value ?? ""}
        onFocus={(e) => {
          e.target.select();
          setOpen(true);
        }}
        onClick={() => setOpen(true)}
        onChange={(e) => {
          setTyped(e.target.value);
          setAt(-1);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            setOpen(true);
            setAt((i) => Math.max(0, Math.min(shown.length - 1, i + (e.key === "ArrowDown" ? 1 : -1))));
          } else if (e.key === "Enter") {
            e.preventDefault();
            if (open && at >= 0) pick(shown[at]);
            else settle();
          } else if (e.key === "Escape" && open) {
            e.preventDefault();
            e.stopPropagation();
            setTyped(null);
            setOpen(false);
          }
        }}
        className={`${look} pr-10`}
      />
      <ChevronDownIcon className={`pointer-events-none absolute right-3.5 top-4 size-4 text-ink/40 transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
      {!exact && fresh && <p className="mt-1.5 text-[13px] leading-5 text-ink/50">{fresh(typed.trim())}</p>}
      {open && shown.length > 0 && (
        <ul
          id={listId}
          role="listbox"
          className="absolute inset-x-0 top-[3.25rem] z-20 max-h-64 overflow-y-auto overscroll-contain rounded-[20px] border border-white/70 bg-neutral-100/95 p-1.5 shadow-[0_24px_80px_rgba(11,11,12,0.18)] backdrop-blur-xl"
        >
          {shown.map((name, i) => (
            <li key={name} id={`${listId}-${i}`} role="option" aria-selected={name === value} ref={i === at ? (item) => item?.scrollIntoView({ block: "nearest" }) : undefined}>
              <button
                type="button"
                tabIndex={-1}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(name)}
                className={`block w-full rounded-2xl px-3.5 py-2.5 text-left text-[15px] transition-colors duration-150 hover:bg-white ${i === at ? "bg-white" : ""} ${name === value ? "font-medium" : ""}`}
              >
                {name}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
