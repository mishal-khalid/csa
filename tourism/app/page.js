import { newestFirst } from "@/lib/documents";
import { Directory } from "./directory";
import { Tile } from "./tile";

export default function Home() {
  return (
    <div className="mx-auto flex min-h-dvh max-w-7xl flex-col px-5 sm:px-8">
      <header>
        {/* eslint-disable-next-line @next/next/no-img-element -- a small SVG, nothing to optimise */}
        <img src="/brand/logo.svg" alt="World Tourism Corporation" className="mt-8 h-14 w-auto lg:mt-10 lg:h-16" />

        {/* the logo's mosaic, pulled wide: the same eight tiles in the same order, its open centre now holds the title */}
        <div className="mt-8 grid grid-cols-4 gap-(--gap) lg:mt-10 lg:grid-cols-8">
          <Tile name="leaves" />
          <Tile name="mountains" />
          <div className="order-last col-span-4 row-span-2 flex flex-col justify-center py-6 lg:order-none lg:px-10 lg:py-0">
            <h1 className="text-5xl leading-none font-semibold tracking-[-0.02em] text-plum lg:text-7xl">Documents</h1>
            <p className="mt-4 max-w-[38ch] text-lg leading-snug text-grey lg:text-xl">The published documents of the World Tourism Corporation CPbc.</p>
          </div>
          <Tile name="sea" />
          <Tile name="sun" />
          <Tile name="star" />
          <Tile name="doorway" />
          <Tile name="flower" />
          <Tile name="rays" />
        </div>
      </header>

      <main className="mt-6 flex-1 lg:mt-16">
        <Directory documents={newestFirst()} />
      </main>

      <footer className="mt-20 grid gap-6 pb-12 text-[15px] leading-relaxed text-grey sm:grid-cols-2 lg:mt-28 lg:grid-cols-8 lg:gap-(--gap)">
        <p className="lg:col-span-3">
          <span className="font-semibold text-ink">World Tourism Corporation CPbc.</span>
          <br />A Public Bonds Company of the Continental Security Agency
        </p>
        <p className="lg:col-span-3">
          World Tourism House, East 42nd Street
          <br />
          New York, NY 10017, United States of America
        </p>
        <p className="lg:col-span-2">
          +1 (212) 555-0160
          <br />
          <a href="mailto:info@worldtourism.csa" className="text-plum underline decoration-[#d0bcd9] underline-offset-4 hover:decoration-plum">
            info@worldtourism.csa
          </a>
        </p>
      </footer>
    </div>
  );
}
