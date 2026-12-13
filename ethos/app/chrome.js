import Link from "next/link";

// The header and footer on every page: the Group's lockup, centred, linking home; a rule; then the
// page's own heading (children), also centred.

const EMAIL = "hello@ethos.com.csa";

export function Header({ children }) {
  return (
    <header className="pt-10 text-center sm:pt-14">
      <Link href="/" className="inline-block rounded-sm outline-offset-4 focus-visible:outline-2 focus-visible:outline-dill">
        {/* eslint-disable-next-line @next/next/no-img-element -- a small SVG, nothing to optimise */}
        <img src="/brand/ethos-lockup.svg" alt="Ethos Group of Companies" width={964} height={294} className="h-11 w-auto sm:h-14" />
      </Link>
      <hr className="mt-8 border-neutral-200 sm:mt-10" />
      {children}
    </header>
  );
}

export function Footer() {
  return (
    <footer className="border-t border-neutral-200 py-8 text-center text-sm text-neutral-500">
      <a href={`mailto:${EMAIL}`} className="hover:text-ink">
        {EMAIL}
      </a>
    </footer>
  );
}

export function Page({ children }) {
  return <div className="mx-auto flex min-h-dvh max-w-6xl flex-col px-5 sm:px-8">{children}</div>;
}
