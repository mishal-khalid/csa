"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { PenIcon } from "../dashboard/icons";
import { primary, problemFor, today, unreachable, uploadFile, WORD } from "./documents";

// Starts signing a Word file: uploads it, has the API read it, and opens the signing screen.
export function useStartSigning() {
  const router = useRouter();
  const [busy, setBusy] = useState(null);
  const [problem, setProblem] = useState(null);

  async function start(file) {
    if (!file || busy) return;
    setProblem(null);
    if (!/\.docx$/i.test(file.name)) return setProblem("Choose a Word file (.docx).");
    setBusy("Uploading…");
    try {
      // some computers don't say what kind of file it is
      const { path, problem, expired } = await uploadFile("word", new Blob([file], { type: WORD }));
      if (expired) return router.replace("/login");
      if (problem) {
        setBusy(null);
        return setProblem(problem);
      }
      setBusy("Reading it…");
      const result = await api("/documents/drafts", { body: { path, name: file.name, today: today() } });
      if (result.status === 401) return router.replace("/login");
      if (result.status !== 201) {
        setBusy(null);
        return setProblem(problemFor(result));
      }
      router.push(`/documents/sign/${result.data.draft.id}`);
    } catch {
      setBusy(null);
      setProblem(unreachable);
    }
  }
  return { start, busy, problem };
}

export default function StartSigning({ signing }) {
  const input = useRef(null);
  return (
    <>
      <button type="button" disabled={Boolean(signing.busy)} onClick={() => input.current?.click()} className={primary}>
        <PenIcon className="size-5" />
        {signing.busy ?? "Sign a Word file"}
      </button>
      <input
        ref={input}
        type="file"
        accept={`.docx,${WORD}`}
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          signing.start(file);
        }}
      />
    </>
  );
}
