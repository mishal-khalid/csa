"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { problemFor } from "./documents";

// how long to wait before each time a drawing that failed is asked for again
const TRIES = [800, 2500, 6000];
// and how often to look again while a font is missing, which the Mac sends by itself once it's installed
const FONTS_AFTER = 12_000;
const rest = (ms) => new Promise((done) => setTimeout(done, ms));
const notShown = "The document couldn’t be shown just now.";

// Keeps a draft's pages up to date with it. Drawing them takes a few seconds, so only one drawing is asked
// for at a time; if there have been changes meanwhile, the newest is asked for next. The pages are only
// fetched if they're a new drawing: moving a stamp, or a new title, doesn't change them.
//
// `preview` is the last one: { revision, drawing, missingFonts, bytes }. `onStamps` is told where the
// portal put the stamps, and `onFail` what went wrong, after trying a few times: then it's `stuck`, until
// `again` is called. Both have to stay the same from one time to the next.
export function useDrawing(id, revision, { onStamps, onFail }) {
  const [preview, setPreview] = useState(null);
  const [stuck, setStuck] = useState(false);
  const newest = useRef(null);
  const shown = useRef({ revision: null, drawing: null });
  const busy = useRef(false);
  const here = useRef(false);

  const follow = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    let failed = 0;
    while (here.current && newest.current && shown.current.revision !== newest.current) {
      const asked = newest.current;
      try {
        const { status, data } = await api(`/documents/drafts/${id}/preview`, { body: {} });
        if (status !== 200) throw { status, data };
        const { url, stamps, ...about } = data;
        let bytes = null;
        if (about.drawing !== shown.current.drawing) {
          const res = await fetch(url);
          if (!res.ok) throw {};
          bytes = await res.arrayBuffer();
        }
        if (!here.current) break;
        failed = 0;
        shown.current = { revision: about.revision, drawing: about.drawing };
        setPreview((before) => ({ ...about, bytes: bytes ?? before.bytes }));
        setStuck(false);
        onStamps(stamps);
        // it's of a change whose answer isn't back yet, so there's nothing newer to ask for
        if (asked === newest.current) break;
      } catch (error) {
        if (!here.current) break;
        // changed while it was being drawn: there's a newer one to ask for
        if (asked !== newest.current) continue;
        // a file that can't be turned into a PDF now can't the next time either
        if (error?.status === 422 || error?.status === 401 || failed === TRIES.length) {
          setStuck(true);
          onFail(error?.status ? problemFor(error) : notShown);
          break;
        }
        await rest(TRIES[failed]);
        failed += 1;
      }
    }
    busy.current = false;
  }, [id, onStamps, onFail]);

  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  useEffect(() => {
    newest.current = revision ?? null;
    const timer = setTimeout(follow, 0);
    return () => clearTimeout(timer);
  }, [revision, follow]);

  // looks again, even if it's the same revision
  const again = useCallback(() => {
    shown.current = { ...shown.current, revision: null };
    setStuck(false);
    follow();
  }, [follow]);
  const waiting = Boolean(preview?.missingFonts.length);
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => document.visibilityState === "visible" && again(), FONTS_AFTER);
    return () => clearInterval(timer);
  }, [waiting, again]);
  const fail = useCallback(() => {
    setStuck(true);
    onFail(notShown);
  }, [onFail]);

  return { preview, stuck, again, fail };
}
