import SigningView from "@/components/documents/SigningView";

export const metadata = { title: "Sign a document" };

// A Word file being signed.
export default async function SigningPage({ params }) {
  const { id } = await params;
  return <SigningView id={id} />;
}
