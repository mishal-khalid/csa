// The documents on the Ethos documents portal (ethos.agee.pro, in-world ethos.com.csa).
//
// To add one: put the PDF in public/documents/<file>.pdf, add an entry below, then run
// `npm run previews` (macOS) to make its first-page image in public/previews/<file>.webp.
//
// Each tile links straight to the PDF, which opens in the browser's own PDF viewer.

// The institutions, in the order their folders are shown on the home page. Each has its own page
// at /<slug> with its documents; a new one needs its card in art/cards/<slug>.svg (then
// `npm run cards`). An institution shows once it has a document.
export const institutions = [
  { slug: "ethos-group", name: "Ethos Group of Companies CPbc. LLC." },
  { slug: "ethos-medicine", name: "Ethos Medicine and Pharmaceuticals Corporation CPbc." },
  { slug: "ethos-institute", name: "Ethos Institute" },
];

export const documents = [
  {
    file: "egc-2026-01",
    company: "Ethos Group of Companies CPbc. LLC.",
    number: "EGC/2026/01",
    title: "Ethos Group of Companies Becomes the Core Public Beneficiary Company of the Continental Security Agency",
    date: "2026-11-12",
  },
  {
    file: "der-001-cir-2026-763",
    company: "Ethos Institute",
    number: "DER-001/CIR/2026/763",
    title: "Placement, Relocation and Restructuring of the Ethos Institute",
    date: "2026-11-17",
  },
  {
    file: "der-001-memo-2026-09",
    company: "Ethos Institute",
    number: "DER-001/MEMO/2026/09",
    title: "Appointment of the Chief Senate Dean and Chief Senate Lecturer",
    date: "2026-11-18",
  },
  {
    // the Ethos Senate's release; Senate documents sit under the Ethos Institute (the user's pick)
    file: "32x923-2026-01",
    company: "Ethos Institute",
    number: "32X923/2026/01",
    title: "Policy on the Ethos Senate and Student Councils",
    date: "2026-11-18",
  },
  {
    file: "empc-ch-1-2026",
    company: "Ethos Medicine and Pharmaceuticals Corporation CPbc.",
    number: "EMPC/CH-1/2026",
    title: "Charter of Establishment of Private Medical Centres Worldwide",
    date: "2026-12-08",
  },
  {
    file: "empc-j-2-2026",
    company: "Ethos Medicine and Pharmaceuticals Corporation CPbc.",
    number: "EMPC/J-2/2026",
    title: "Joint Directive on Centre Operations and Facilities",
    date: "2026-12-08",
  },
  {
    file: "empc-j-3-2026",
    company: "Ethos Medicine and Pharmaceuticals Corporation CPbc.",
    number: "EMPC/J-3/2026",
    title: "Joint Announcement on the Official Logos of the Medical Centres",
    date: "2026-12-13",
  },
  {
    file: "empc-a-4-2026",
    company: "Ethos Medicine and Pharmaceuticals Corporation CPbc.",
    number: "EMPC/A-4/2026",
    title: "Announcement on the Members of the Medical Centres Committee",
    date: "2026-12-13",
  },
  {
    file: "empc-a-5-2026",
    company: "Ethos Medicine and Pharmaceuticals Corporation CPbc.",
    number: "EMPC/A-5/2026",
    title: "Announcement on the Members of the Pharmaceutical Affairs Committee",
    date: "2026-12-13",
  },
  {
    file: "empc-bc-6-2026",
    company: "Ethos Medicine and Pharmaceuticals Corporation CPbc.",
    number: "EMPC/BC-6/2026",
    title: "Announcement on the Appointment of the Heads of the Hospitals and Clinics",
    date: "2026-12-14",
  },
  {
    file: "empc-bc-7-2026",
    company: "Ethos Medicine and Pharmaceuticals Corporation CPbc.",
    number: "EMPC/BC-7/2026",
    title: "Announcement on the Brand Identity of Ethos General Hospital",
    date: "2026-12-16",
  },
  {
    file: "empc-a-8-2026",
    company: "Ethos Medicine and Pharmaceuticals Corporation CPbc.",
    number: "EMPC/A-8/2026",
    title: "Announcement on the Brand Identity of Ethos Emergency",
    date: "2026-12-16",
  },
  {
    file: "empc-al-9-2026",
    company: "Ethos Medicine and Pharmaceuticals Corporation CPbc.",
    number: "EMPC/AL-9/2026",
    title: "Letter of Appointment: Leadership of Ethos General Hospital Michigan",
    date: "2026-12-16",
  },
];

export const pdfUrl = (doc) => `/documents/${doc.file}.pdf`;
export const previewUrl = (doc) => `/previews/${doc.file}.webp`;
export const cardUrl = (institution) => `/cards/${institution.slug}.webp`;

// The institutions that have documents, each with its documents newest first. Documents with the
// same date keep the reverse of their order in the list above, so add each new one after the
// ones before it (EMPC's numbers run across all its documents: CH-1, J-2, J-3, A-4...).
export function withDocuments() {
  const known = new Set(institutions.map((i) => i.name));
  const unknown = documents.map((d) => d.company).filter((c) => !known.has(c));
  if (unknown.length) throw new Error(`Add these to the institutions in lib/documents.js: ${[...new Set(unknown)].join(", ")}`);

  return institutions
    .map((institution) => ({
      ...institution,
      documents: documents
        .filter((d) => d.company === institution.name)
        .sort((a, b) => b.date.localeCompare(a.date) || documents.indexOf(b) - documents.indexOf(a)),
    }))
    .filter((institution) => institution.documents.length > 0);
}

export const findInstitution = (slug) => withDocuments().find((i) => i.slug === slug);

// "12 Nov 2026"
export function shortDate(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}
