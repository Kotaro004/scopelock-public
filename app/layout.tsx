import type { Metadata } from "next";
import type { ReactNode } from "react";
import { SessionProvider } from "../src/components/session";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "SCOPELOCK", template: "%s | SCOPELOCK" },
  description: "Control de alcance para agencias y clientes",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="es">
      <body className="font-sans antialiased">
        <SessionProvider>{children}</SessionProvider>
      </body>
    </html>
  );
}
