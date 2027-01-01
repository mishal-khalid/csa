import DocumentView from "@/components/documents/DocumentView";

export const metadata = { title: "Document" };

// A document in the library.
export default async function DocumentPage({ params }) {
  const { id } = await params;
  return <DocumentView id={id} />;
}
