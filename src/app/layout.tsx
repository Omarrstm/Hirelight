import type { Metadata } from "next";
import { Bricolage_Grotesque, Inter } from "next/font/google";
import "./globals.css";

// next/font downloads these at build time and serves them from our own domain:
// the browser never requests Google Fonts.
// Body text (from the design). Variable font, so every weight we use is included.
const inter = Inter({ variable: "--font-inter", subsets: ["latin"], display: "swap" });
// Display face for headings (from the design).
const bricolage = Bricolage_Grotesque({
  variable: "--font-bricolage",
  subsets: ["latin"],
  weight: ["500", "700", "800"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "Hirelight",
  description: "AI job-application helper that rewords your real experience for each job.",
};

// Runs before first paint so a saved theme choice never flashes the wrong colors.
const themeInit = `try{var t=localStorage.getItem("theme");if(t==="light"||t==="dark")document.documentElement.setAttribute("data-theme",t)}catch(e){}`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${inter.variable} ${bricolage.variable} h-full antialiased`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInit }} />
      </head>
      <body className="min-h-full flex flex-col bg-page text-body">{children}</body>
    </html>
  );
}
