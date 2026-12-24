import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import localFont from "next/font/local";
import { ToastProvider } from "@/components/ui/toast";
import { THEME_COOKIE } from "@/lib/theme";
import "./globals.css";

/**
 * Plex Mono does the talking. Every number, code and label is set in it, which
 * makes the interface read like an instrument panel rather than a web form —
 * apt for a plant where everything already carries a batch code and a
 * timestamp. Plex Sans handles prose so the mono stays a deliberate signal.
 *
 * The files are in the repo (Latin only, licence beside them) so a build never
 * depends on Google Fonts answering.
 */
const plexSans = localFont({
  src: "./fonts/ibm-plex-sans-latin-variable.woff2",
  weight: "100 700",
  variable: "--font-plex-sans",
  display: "swap",
});

const plexMono = localFont({
  src: [
    { path: "./fonts/ibm-plex-mono-latin-400.woff2", weight: "400" },
    { path: "./fonts/ibm-plex-mono-latin-500.woff2", weight: "500" },
    { path: "./fonts/ibm-plex-mono-latin-600.woff2", weight: "600" },
  ],
  variable: "--font-plex-mono",
  display: "swap",
  // The generated fallback is Arial, stretched. Until Plex Mono arrives, a
  // real monospace from --font-mono keeps digits in their columns.
  adjustFontFallback: false,
});

export const metadata: Metadata = {
  title: { default: "Aavis IT Desk", template: "%s · Aavis IT Desk" },
  description: "Internal IT support desk for Aavis Pharma.",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#e9edf3" },
    { media: "(prefers-color-scheme: dark)", color: "#0a0e12" },
  ],
};

/**
 * The theme is resolved on the server from a cookie and written straight onto
 * <html>, so the first paint is already correct. That avoids both the flash of
 * the wrong theme and the inline bootstrap script a client-side read needs —
 * a <script> inside the React tree logs a warning on every render.
 */
/**
 * Stamped at build time from the CI commit SHA. Cloudflare's "Retry
 * deployment" rebuilds the *original* commit rather than the branch head, so a
 * deploy can succeed while shipping older code. This makes what is actually
 * live checkable with a single curl instead of guessing from asset hashes.
 */
const BUILD_COMMIT = process.env.NEXT_PUBLIC_BUILD_COMMIT ?? "local";

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const theme = (await cookies()).get(THEME_COOKIE)?.value;
  // On <html>, not <body>: globals.css builds --font-sans from these on :root,
  // and a variable set lower down is invisible there.
  const fonts = `${plexSans.variable} ${plexMono.variable}`;

  return (
    <html
      lang="en"
      className={theme === "light" ? fonts : `${fonts} dark`}
      suppressHydrationWarning
    >
      <head>
        <meta name="x-build-commit" content={BUILD_COMMIT} />
      </head>
      <body className="antialiased">
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
