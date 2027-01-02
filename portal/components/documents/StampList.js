"use client";

import { PenIcon, PlusIcon, TrashIcon } from "../dashboard/icons";
import { card, heading, quiet } from "./documents";
import { Slider } from "./PersonForm";

const small = "grid size-10 shrink-0 place-items-center rounded-full text-ink/45 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink";

// The stamps on a document, beside its pages: each can be resized, turned, sent to another page, changed
// for another or taken off. Only the `chosen` one is opened up, so that many still fit.
export default function StampList({ stamps, infoOf, pictures, pages, chosen, none, onChoose, onChange, onPage, onSwap, onRemove, onAdd }) {
  return (
    <section className={card}>
      <h2 className={heading}>{stamps.length > 1 ? "Stamps" : "Stamp"}</h2>
      {stamps.length === 0 && <p className="mt-4 text-[15px] leading-6 text-ink/60">{none}</p>}
      <ul className="mt-4 space-y-3 empty:hidden">
        {stamps.map((stamp) => {
          const info = infoOf(stamp);
          const src = pictures[`stamps/${stamp.stampId}`];
          const open = stamp.id === chosen;
          return (
            <li key={stamp.id} className={`rounded-[20px] ring-1 transition-shadow duration-200 ${open && stamps.length > 1 ? "ring-ink/35" : "ring-ink/10"}`}>
              <div className="flex items-center gap-1 pr-2">
                <button type="button" aria-expanded={open} onClick={() => onChoose(stamp.id)} className={`flex min-w-0 flex-1 items-center gap-3.5 rounded-[20px] text-left focus-visible:outline-2 focus-visible:outline-ink ${open ? "p-4" : "px-4 py-3"}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- from memory, nothing to optimise */}
                  {src ? <img src={src} alt="" className={`shrink-0 object-contain ${open ? "size-14" : "size-9"}`} /> : <span className={`shrink-0 ${open ? "size-14" : "size-9"}`} />}
                  <span className="min-w-0 flex-1">
                    <span className={`block text-[15px] font-medium leading-5 ${open ? "" : "truncate"}`}>{info?.name ?? "Not in the library any more"}</span>
                    {pages > 1 && !open && stamp.page > 0 && <span className="block text-[13px] text-ink/50">Page {stamp.page}</span>}
                  </span>
                </button>
                {open && (
                  <button type="button" aria-label="Use another stamp here" title="Use another stamp here" onClick={() => onSwap(stamp)} className={`${small} hover:bg-ink/[0.05] hover:text-ink`}>
                    <PenIcon className="size-[18px]" />
                  </button>
                )}
                <button type="button" aria-label={`Take off the stamp of ${info?.name ?? "an institution"}`} title="Take it off" onClick={() => onRemove(stamp)} className={`${small} hover:bg-maroon/[0.08] hover:text-maroon`}>
                  <TrashIcon className="size-[18px]" />
                </button>
              </div>
              {open && info && (
                <div className="space-y-3 border-t border-ink/10 px-4 py-3.5">
                  <Slider name="Size" value={stamp.width} onChange={(width) => onChange({ ...stamp, width })} min={20} max={60} unit=" mm" />
                  <Slider name="Turn" value={stamp.angle} onChange={(angle) => onChange({ ...stamp, angle })} min={-180} max={180} unit="°" />
                  {pages > 1 && stamp.page > 0 && <Slider name="Page" value={stamp.page} onChange={(page) => onPage(stamp, page)} min={1} max={pages} unit={` of ${pages}`} />}
                  <p className="pt-1 text-sm text-ink/50">
                    {stamp.auto && stamp.angle === 0 ? (
                      "Drag it on the page to move it."
                    ) : (
                      <button type="button" onClick={() => onChange({ ...stamp, auto: true, page: 0, angle: 0 })} className="font-medium text-ink/60 underline underline-offset-4 hover:text-ink">
                        Put it back beside the signature
                      </button>
                    )}
                  </p>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <button type="button" onClick={onAdd} className={`${quiet} mt-4 w-full`}>
        <PlusIcon className="size-5" />
        {stamps.length ? "Add another stamp" : "Add a stamp"}
      </button>
    </section>
  );
}
