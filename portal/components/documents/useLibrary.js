"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";

// Everyone in the signature library, every stamp, and the names there are to choose from when filing
// something, each with a way to load them again after a change (null until they're here).
function useList(name) {
  const [list, setList] = useState(null);
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  useEffect(() => {
    let current = true;
    api(`/documents/${name}`).then(
      ({ status, data }) => current && setList(status === 200 ? data[name] : []),
      () => current && setList([]),
    );
    return () => {
      current = false;
    };
  }, [name, version]);
  return { list, version, reload };
}
export function usePeople() {
  const { list, ...rest } = useList("signatories");
  return { people: list, ...rest };
}
export function useStamps() {
  const { list, ...rest } = useList("stamps");
  return { stamps: list, ...rest };
}

export function useChoices() {
  const [choices, setChoices] = useState(null);
  const reload = useCallback(
    () =>
      api("/documents/choices").then(
        ({ status, data }) => status === 200 && setChoices(data),
        () => {},
      ),
    [],
  );
  useEffect(() => {
    reload();
  }, [reload]);
  return { choices, reload };
}

// an institution's name as what the API takes: one with a folder already, or a name
export function institutionNamed(name, choices) {
  const same = choices.institutions.find((one) => one.name === name);
  return same ? { id: same.id } : { name };
}
export const institutionNames = (choices) => [...choices.institutions.map(({ name }) => name), ...choices.others];
