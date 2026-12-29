import type { ReactNode } from "react";
import { OrgShell, RequireSession } from "../../../src/components/org-shell";

export default async function OrgLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ orgId: string }>;
}) {
  const { orgId } = await params;
  return (
    <RequireSession>
      <OrgShell orgId={orgId}>{children}</OrgShell>
    </RequireSession>
  );
}
