// One of the logo's eight tiles. They are decoration here, so they have no alt text.
export function Tile({ name, turn = 0, className = "" }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- a small SVG, nothing to optimise
    <img
      src={`/tiles/${name}.svg`}
      alt=""
      width={64}
      height={64}
      className={`block aspect-square w-full ${className}`}
      style={turn ? { transform: `rotate(${turn}deg)` } : undefined}
    />
  );
}
