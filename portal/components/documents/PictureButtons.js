"use client";

import { PasteIcon, UploadIcon } from "../dashboard/icons";
import { quiet } from "./documents";

export const round = "grid size-12 shrink-0 place-items-center rounded-full bg-white ring-1 ring-ink/10 transition-colors duration-300 ease-soft hover:bg-ink/[0.04] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:text-ink/30 aria-pressed:bg-ink aria-pressed:text-white";

// the two ways to give a picture: choosing a file, and pasting one that's been copied
export default function PictureButtons({ again, onFile, onPaste, children }) {
  return (
    <div className="mt-4 flex gap-2">
      <label className={`${quiet} min-w-0 flex-1 cursor-pointer whitespace-nowrap focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ink`}>
        <UploadIcon className="size-[18px] shrink-0" />
        {again ? "Replace" : "Choose a picture"}
        <input
          type="file"
          accept="image/*"
          className="sr-only"
          onChange={(e) => {
            onFile(e.target.files[0]);
            e.target.value = "";
          }}
        />
      </label>
      <button type="button" onClick={onPaste} aria-label="Paste a copied picture" title="Paste a copied picture" className={round}>
        <PasteIcon className="size-5" />
      </button>
      {children}
    </div>
  );
}
