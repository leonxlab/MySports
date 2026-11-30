import type { Metadata } from "next";
import { AppNavigation } from "@/components/AppNavigation";
import { SessionProvider } from "@/modules/accounts/components/SessionProvider";
import "./globals.css";

export const metadata: Metadata = {
  title: "Peluit",
  description: "Skor, statistik, dan open play olahraga",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id">
      <body>
        <SessionProvider>
          <AppNavigation>{children}</AppNavigation>
        </SessionProvider>
      </body>
    </html>
  );
}
