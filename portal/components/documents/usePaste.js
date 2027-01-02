"use client";

import { useEffect } from "react";

const pictureIn = (data) => [...data.files].find(({ type }) => type.startsWith("image/"));

// Takes a copied picture, from the keyboard (anywhere, while `on`) or with the function it returns, which
// a Paste button calls. `take` gets the picture, and `say` what went wrong.
export function usePaste(take, say, on = true) {
  useEffect(() => {
    if (!on) return;
    const pasted = (e) => {
      const file = pictureIn(e.clipboardData);
      // words copied from Word bring a picture of themselves along: in a field, the words are what's meant
      const words = e.target.matches?.("input, textarea") && e.clipboardData.types.includes("text/plain");
      if (!file || words) return;
      e.preventDefault();
      take(file);
    };
    window.addEventListener("paste", pasted);
    return () => window.removeEventListener("paste", pasted);
  });

  return async () => {
    let items;
    try {
      items = await navigator.clipboard.read();
    } catch {
      return say("Your browser didn’t let the portal read what you copied. Allow it for this page, or press ⌘V or Ctrl+V instead.");
    }
    for (const item of items) {
      const type = item.types.find((type) => type.startsWith("image/"));
      if (type) return take(await item.getType(type));
    }
    say("There’s no picture in what you copied. If you copied a file, press ⌘V or Ctrl+V instead.");
  };
}
