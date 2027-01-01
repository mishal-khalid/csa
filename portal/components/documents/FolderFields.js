"use client";

import Combo from "./Combo";
import { institutionNames } from "./useLibrary";

const label = "mb-2 block text-sm font-medium";

// The folder a document goes in: whose it is and what type it is (the year is its date's). `note` says
// how each was found.
export default function FolderFields({ institution, type, choices, onInstitution, onType, notes = {} }) {
  const isNew = institution && !institutionNames(choices).includes(institution);
  return (
    <>
      <div>
        <label htmlFor="institution" className={label}>
          Institution
        </label>
        <Combo id="institution" value={institution} options={institutionNames(choices)} onChange={onInstitution} placeholder="Whose document is it?" fresh={(name) => name && `Makes a new folder for “${name}”.`} invalid={!institution} />
        <p className="mt-1.5 text-[13px] leading-5 text-ink/50">{institution ? (isNew ? "This makes a new folder." : notes.institution) : "It couldn’t be told from the document. Choose it once, and the next one like it goes there by itself."}</p>
      </div>
      <div>
        <label htmlFor="type" className={label}>
          Type
        </label>
        <Combo id="type" value={type} options={choices.types} onChange={onType} placeholder="e.g. Notice" fresh={(name) => name && `Adds “${name}” as a type.`} invalid={!type} />
        <p className="mt-1.5 text-[13px] leading-5 text-ink/50">{type ? notes.type : "It couldn’t be told from the document."}</p>
      </div>
    </>
  );
}
