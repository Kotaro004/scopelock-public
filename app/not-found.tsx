import type { Metadata } from "next";
import { ErrorView } from "../src/components/error-view";

export const metadata: Metadata = { title: "Página no encontrada" };

export default function NotFound() {
  return (
    <main className="mx-auto max-w-3xl px-5 py-12 sm:px-8 sm:py-20">
      <ErrorView code="not_found" />
    </main>
  );
}
