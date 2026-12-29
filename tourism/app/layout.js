import "./globals.css";

// The World Tourism Corporation's document directory: one page, one row per document, each opening
// its PDF. It shares nothing with the other sites in this repository.

// Link previews need the full public address: SITE_URL if set, else the Vercel project's production
// domain (Vercel sets it at build time), else the local dev server.
const vercelDomain = process.env.VERCEL_PROJECT_PRODUCTION_URL;
const siteUrl = process.env.SITE_URL ?? (vercelDomain ? `https://${vercelDomain}` : "http://localhost:3700");

// General Sans comes from its maker's own service. Its licence doesn't allow the font files to be
// kept in a public repository, so they aren't in this one.
const FONT = "https://api.fontshare.com/v2/css?f[]=general-sans@400,500,600&display=swap";

export const metadata = {
  metadataBase: new URL(siteUrl),
  title: "Documents · World Tourism Corporation",
  description: "The published documents of the World Tourism Corporation CPbc.",
  openGraph: {
    siteName: "World Tourism Corporation",
    type: "website",
    images: [{ url: "/link-preview.png", width: 1200, height: 630, alt: "Documents of the World Tourism Corporation" }],
  },
  twitter: { card: "summary_large_image" },
  // kept out of search engines like the other sites here; next.config.mjs also covers the PDFs
  robots: { index: false, follow: false },
};

export const viewport = { themeColor: "#faf8fa" };

export default function RootLayout({ children }) {
  return (
    <html lang="en" className="antialiased">
      <head>
        <link rel="preconnect" href="https://cdn.fontshare.com" crossOrigin="anonymous" />
        <link rel="stylesheet" href={FONT} precedence="default" />
      </head>
      <body className="font-sans">{children}</body>
    </html>
  );
}
