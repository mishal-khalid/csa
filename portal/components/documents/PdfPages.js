"use client";

import { useEffect, useRef, useState } from "react";
import { linesOf, marksOf, openPdf } from "@/lib/pdf";

// how wide a page is drawn, in dots: sharp on any screen it fits
const DOTS = 1640;

// A PDF's pages, one under another, drawn in the page itself so that they look the same in every
// browser. Each page's words are there for screen readers too. `over` draws something on top of each
// place to sign (see lib/pdf.js), given where it is.
// `layer` draws something anywhere on a page, given the page's number, width in millimetres and shape.
// `onPages` is told how many pages there are.
export default function PdfPages({ bytes, onProblem, over, layer, onPages }) {
  const [pdf, setPdf] = useState(null);

  useEffect(() => {
    let opened = null;
    let current = true;
    // PDF.js takes the bytes it's given for itself, so it gets a copy
    openPdf(bytes.slice(0))
      .then((document) => {
        opened = document;
        if (current) {
          setPdf(document);
          onPages?.(document.numPages);
        } else document.loadingTask.destroy();
      })
      .catch(() => current && onProblem());
    return () => {
      current = false;
      opened?.loadingTask.destroy();
    };
  }, [bytes, onProblem, onPages]);

  if (!pdf) return null;
  return (
    <ol className="space-y-4 sm:space-y-6">
      {Array.from({ length: pdf.numPages }, (_, i) => (
        <Page key={i} pdf={pdf} number={i + 1} over={over} layer={layer} />
      ))}
    </ol>
  );
}

function Page({ pdf, number, over, layer }) {
  const canvasRef = useRef(null);
  const [words, setWords] = useState("");
  const [marks, setMarks] = useState([]);
  const [size, setSize] = useState(null);

  useEffect(() => {
    let task = null;
    let current = true;
    (async () => {
      const page = await pdf.getPage(number);
      if (!current) return;
      const viewport = page.getViewport({ scale: DOTS / page.getViewport({ scale: 1 }).width });
      // drawn out of sight first, so that a page that's being replaced stays up until the new one is ready
      const draft = Object.assign(document.createElement("canvas"), { width: Math.round(viewport.width), height: Math.round(viewport.height) });
      task = page.render({ canvas: draft, viewport });
      await task.promise;
      const [lines, found] = await Promise.all([linesOf(page), marksOf(page)]);
      if (!current) return;
      const canvas = canvasRef.current;
      canvas.width = draft.width;
      canvas.height = draft.height;
      canvas.getContext("2d").drawImage(draft, 0, 0);
      setWords(lines.join("\n"));
      setMarks(found);
      const { width, height } = page.getViewport({ scale: 1 });
      setSize({ number, millimetres: (width / 72) * 25.4, ratio: height / width });
    })().catch(() => {});
    return () => {
      current = false;
      task?.cancel();
    };
  }, [pdf, number]);

  return (
    <li className="relative" data-sheet={number} data-millimetres={size?.millimetres}>
      {/* A4 until the page is drawn, so that nothing jumps */}
      <canvas ref={canvasRef} width="595" height="842" aria-hidden="true" className="block w-full rounded-[10px] bg-white ring-1 ring-black/5 shadow-[0_24px_60px_-32px_rgba(11,11,12,0.35)]" />
      {over && marks.map((mark) => over(mark))}
      {size && layer?.(size)}
      <p className="sr-only">
        Page {number}. {words}
      </p>
    </li>
  );
}
