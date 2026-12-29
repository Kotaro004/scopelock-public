import type { Metadata } from "next";
import { ChangeDetail } from "../../../../../../../src/components/change-detail";

export const metadata: Metadata = { title: "Cambio de alcance" };

export default async function ChangePage({ params }: { params: Promise<{ projectId: string; changeId: string }> }) {
  const { projectId, changeId } = await params;
  // key evita que el motivo o el resultado de un cambio aparezcan en otro.
  return <ChangeDetail key={changeId} projectId={projectId} changeId={changeId} />;
}
