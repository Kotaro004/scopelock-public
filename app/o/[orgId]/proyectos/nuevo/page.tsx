import type { Metadata } from "next";
import { NewProject } from "../../../../../src/components/new-project";

export const metadata: Metadata = { title: "Crear proyecto" };

export default function NewProjectPage() {
  return <NewProject />;
}
