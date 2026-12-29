import type { Metadata } from "next";
import { Requests } from "../../../../src/components/requests";

export const metadata: Metadata = { title: "Solicitudes pendientes" };

export default function RequestsPage() {
  return <Requests />;
}
