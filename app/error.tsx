"use client";

import { ErrorView } from "../src/components/error-view";

/** Next.js 16.5 entrega `retry`. vinext 1.4 todavía entrega `reset`. */
type Props = { error: unknown; retry?: () => void; reset?: () => void };

export default function RenderError({ retry, reset }: Props) {
  return (
    <main className="mx-auto max-w-3xl px-5 py-12 sm:px-8 sm:py-20">
      <ErrorView code="internal" onRetry={retry ?? reset} />
    </main>
  );
}
