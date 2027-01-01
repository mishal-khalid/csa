"use client";

import { useEffect, useState } from "react";

const API = process.env.NEXT_PUBLIC_API_URL;

// Someone's signature from the library. Only the API can show it, to an admin, so it's fetched like
// everything else and never has an address of its own. `version` changes when a new one is saved.
export default function SignatureImage({ person, version = 0, className = "" }) {
  const [src, setSrc] = useState(null);

  useEffect(() => {
    if (!person.ready) return;
    let address = null;
    let current = true;
    fetch(`${API}/documents/signatories/${person.id}/image`, { credentials: "include" })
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
  }, [person.id, person.ready, version]);

  // eslint-disable-next-line @next/next/no-img-element -- from memory, nothing to optimise
  return src ? <img src={src} alt={`Signature of ${person.name}`} className={className} /> : <span className={className} />;
}
