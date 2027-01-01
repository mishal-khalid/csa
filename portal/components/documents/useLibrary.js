"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";

// everyone in the signature library, and the names there are to choose from when filing something, with a
// way to load them again after a change (null until they're here)
export function usePeople() {
  const [people, setPeople] = useState(null);
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  useEffect(() => {
    let current = true;
    api("/documents/signatories").then(
      ({ status, data }) => current && setPeople(status === 200 ? data.signatories : []),
      () => current && setPeople([]),
    );
    return () => {
      current = false;
    };
  }, [version]);
  return { people, version, reload };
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
