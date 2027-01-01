// how much of the page's width an institution takes: as many cards as it has, so that small ones share a row
const spans = [
  ["", ""],
  ["sm:col-span-2", "sm:grid-cols-2"],
  ["sm:col-span-2 xl:col-span-3", "sm:grid-cols-2 xl:grid-cols-3"],
];

// Cards under the institution each belongs to, institutions in order of name. `entries` are
// { key, institution, … }, and `children` draws the card for one.
export default function ByInstitution({ entries, children }) {
  const groups = new Map();
  for (const entry of entries) {
    const { id, name } = entry.institution;
    if (!groups.has(id)) groups.set(id, { id, name, inside: [] });
    groups.get(id).inside.push(entry);
  }
  return (
    <div className="grid gap-x-4 gap-y-10 sm:grid-cols-2 xl:grid-cols-3">
      {[...groups.values()]
        .sort((a, b) => a.name.localeCompare(b.name))
        .map(({ id, name, inside }) => {
          const [width, columns] = spans[Math.min(inside.length, 3) - 1];
          return (
            <section key={id} aria-labelledby={`at-${id}`} className={`flex flex-col ${width}`}>
              <h2 id={`at-${id}`} className="mb-4 font-serif text-2xl font-semibold leading-tight tracking-tight">
                {name}
              </h2>
              <ul className={`mt-auto grid gap-4 ${columns}`}>
                {inside.map((entry) => (
                  <li key={entry.key}>{children(entry)}</li>
                ))}
              </ul>
            </section>
          );
        })}
    </div>
  );
}
