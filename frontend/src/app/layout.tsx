import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { AppNavigation } from "@/components/AppNavigation";
import { SessionProvider } from "@/modules/accounts/components/SessionProvider";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-inter",
});

export const metadata: Metadata = {
  title: "Peluit",
  description: "Skor, statistik, dan open play olahraga",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#0b1220" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html className={inter.variable} lang="id">
      <body>
        <SessionProvider>
          <AppNavigation>{children}</AppNavigation>
        </SessionProvider>
      </body>
    </html>
  );
}
