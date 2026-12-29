import type { Metadata } from "next";
import { ProjectDetail } from "../../../../../src/components/project-detail";

export const metadata: Metadata = { title: "Proyecto" };

export default async function ProjectPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  return <ProjectDetail projectId={projectId} />;
}
