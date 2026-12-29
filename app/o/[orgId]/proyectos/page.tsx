import type { Metadata } from "next";
import { ProjectList } from "../../../../src/components/project-list";

export const metadata: Metadata = { title: "Proyectos" };

export default function ProjectsPage() {
  return <ProjectList />;
}
