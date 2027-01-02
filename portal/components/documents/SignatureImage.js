"use client";

import { useEffect, useRef, useState } from "react";

const API = process.env.NEXT_PUBLIC_API_URL;

// The local address of a signature or a stamp in the library, or null until it's here. Only the API can
// show one, to an admin, so it's fetched like everything else and never has an address of its own.
// `version` changes when a new one is saved.
export function usePicture(path, ready, version = 0) {
  const [src, setSrc] = useState(null);

  useEffect(() => {
    if (!path || !ready) return;
    let address = null;
    let current = true;
    fetch(`${API}/documents/${path}/image`, { credentials: "include" })
      .then((res) => (res.ok ? res.blob() : null))
      .then((blob) => {
        if (!current || !blob) return;
        address = URL.createObjectURL(blob);
        setSrc(address);
      })
      .catch(() => {});
    return () => {
      current = false;
      if (address) URL.revokeObjectURL(address);
    };
  }, [path, ready, version]);

  return src;
}

// The same for several at once, as { path: address }. Each is fetched once, and stays until this is gone;
// with a new `version`, what's here is shown until its newer one is.
export function usePictures(paths, version = 0) {
  const [pictures, setPictures] = useState({});
  const fetched = useRef({ version, paths: new Set() });
  const addresses = useRef([]);
  const wanted = [...new Set(paths)].sort().join(" ");

  useEffect(() => {
    if (fetched.current.version !== version) fetched.current = { version, paths: new Set() };
    const { paths } = fetched.current;
    for (const path of wanted.split(" ").filter((path) => path && !paths.has(path))) {
      paths.add(path);
      fetch(`${API}/documents/${path}/image`, { credentials: "include" })
        .then((res) => (res.ok ? res.blob() : Promise.reject()))
        .then((blob) => {
          const address = URL.createObjectURL(blob);
          addresses.current.push(address);
          setPictures((now) => ({ ...now, [path]: address }));
        })
        .catch(() => paths.delete(path));
    }
  }, [wanted, version]);
  useEffect(
    () => () => {
      addresses.current.forEach((address) => URL.revokeObjectURL(address));
      addresses.current = [];
      fetched.current = { version: null, paths: new Set() };
    },
    [],
  );

  return pictures;
}

export default function SignatureImage({ person, version = 0, className = "" }) {
  const src = usePicture(`signatories/${person.id}`, person.ready, version);
  // eslint-disable-next-line @next/next/no-img-element -- from memory, nothing to optimise
  return src ? <img src={src} alt={`Signature of ${person.name}`} className={className} /> : <span className={className} />;
}
