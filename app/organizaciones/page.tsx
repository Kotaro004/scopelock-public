import type { Metadata } from "next";
import { RequireSession } from "../../src/components/org-shell";
import { Organizations } from "../../src/components/organizations";

export const metadata: Metadata = { title: "Organizaciones" };

export default function OrganizationsPage() {
  return (
    <RequireSession>
      <Organizations />
    </RequireSession>
  );
}
