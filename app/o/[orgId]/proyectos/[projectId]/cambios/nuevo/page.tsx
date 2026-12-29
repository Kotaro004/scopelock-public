import type { Metadata } from "next";
import { NewChange } from "../../../../../../../src/components/new-change";

export const metadata: Metadata = { title: "Proponer cambio" };

export default async function NewChangePage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  return <NewChange projectId={projectId} />;
}
