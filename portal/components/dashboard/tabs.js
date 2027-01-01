import { DirectoryIcon, DocumentsIcon, FingerprintIcon, GazetteIcon, HomeIcon, UsersIcon } from "./icons";
import { DirectorySkeleton, DocumentsSkeleton, FingerprintsSkeleton, GazetteEditorSkeleton, GazetteSkeleton, HomeSkeleton, UsersSkeleton } from "./skeletons";

// The portal's tabs, in sidebar order. New tabs are added here, with a page under app/(dashboard).
// A tab with `roles` shows only to accounts with one of them, and one marked `main` only to the
// main account (the API checks again). `Skeleton` stands in for the tab while it loads.
export const tabs = [
  { href: "/", label: "Home", Icon: HomeIcon, Skeleton: HomeSkeleton },
  { href: "/directory", label: "Directory", Icon: DirectoryIcon, Skeleton: DirectorySkeleton },
  { href: "/documents", label: "Documents", Icon: DocumentsIcon, roles: ["ADMIN"], Skeleton: DocumentsSkeleton },
  { href: "/gazette", label: "Gazette", Icon: GazetteIcon, roles: ["ADMIN"], Skeleton: GazetteSkeleton },
  { href: "/users", label: "Users", Icon: UsersIcon, roles: ["ADMIN"], Skeleton: UsersSkeleton },
  { href: "/fingerprints", label: "Fingerprints", Icon: FingerprintIcon, main: true, Skeleton: FingerprintsSkeleton },
];

export const tabsFor = (account) =>
  tabs.filter((tab) => (!tab.roles || tab.roles.includes(account.role)) && (!tab.main || account.main));

// the skeleton for a page's address (Home's for any other)
export function skeletonFor(pathname) {
  if (pathname.startsWith("/gazette/")) return <GazetteEditorSkeleton />;
  if (pathname.startsWith("/documents/") && pathname !== "/documents/signatures") return <GazetteEditorSkeleton />;
  if (pathname === "/documents/signatures") return <DocumentsSkeleton />;
  const Skeleton = tabs.find((tab) => tab.href === pathname)?.Skeleton ?? HomeSkeleton;
  return <Skeleton />;
}
