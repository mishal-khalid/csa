import { Suspense } from "react";
import LibraryView from "@/components/documents/LibraryView";
import { DocumentsSkeleton } from "@/components/dashboard/skeletons";

export const metadata = { title: "Documents" };

// The Documents tab (admins only): the document library, and the way to sign a Word file.
export default function DocumentsPage() {
  return (
    <Suspense fallback={<DocumentsSkeleton />}>
      <LibraryView />
    </Suspense>
  );
}
