import { addDays } from "../format";
import type { AuditEvent, Change, Client, Membership, Organization, Project } from "../types";

/** Personas, empresas e importes ficticios. Los correos usan el dominio reservado .test. */

export type MockUser = {
  id: string;
  email: string;
  label: string;
  detail: string;
  memberships: (Membership & { active: boolean })[];
};

export type MockDb = {
  users: MockUser[];
  clients: Record<string, Client[]>;
  projects: Project[];
  changes: Change[];
  events: AuditEvent[];
};

export const DEMO_PASSWORD = "demo";

const uuid = (group: number, n: number) =>
  `${String(group).padStart(8, "0")}-0000-4000-8000-${String(n).padStart(12, "0")}`;

export const ids = {
  norte: uuid(1, 1),
  boreal: uuid(1, 2),
  arrieta: uuid(2, 1),
  lumbre: uuid(2, 2),
  tejido: uuid(2, 3),
  nora: uuid(3, 1),
  marcos: uuid(3, 2),
  ines: uuid(3, 3),
  pau: uuid(3, 4),
  sara: uuid(3, 5),
  tienda: uuid(4, 1),
  carta: uuid(4, 2),
  catalogo: uuid(4, 3),
  fichas: uuid(5, 1),
  suscripcion: uuid(5, 2),
  sorteo: uuid(5, 3),
  idiomas: uuid(5, 4),
  reservas: uuid(5, 5),
  fotografia: uuid(5, 6),
} as const;

export function createFixtures(): MockDb {
  const norte: Organization = { id: ids.norte, name: "Estudio Norte" };
  const boreal: Organization = { id: ids.boreal, name: "Taller Boreal" };

  const db: MockDb = {
    users: [
      {
        id: ids.nora,
        email: "agencia@scopelock.test",
        label: "Agencia",
        detail: "Estudio Norte",
        memberships: [{ organization: norte, role: "agency", active: true }],
      },
      {
        id: ids.marcos,
        email: "cliente@scopelock.test",
        label: "Cliente",
        detail: "Cafés Arrieta, cuenta de Estudio Norte",
        memberships: [{ organization: norte, role: "client", clientId: ids.arrieta, active: true }],
      },
      {
        id: ids.ines,
        email: "otro-cliente@scopelock.test",
        label: "Otro cliente",
        detail: "Restaurante Lumbre, cuenta de Estudio Norte",
        memberships: [{ organization: norte, role: "client", clientId: ids.lumbre, active: true }],
      },
      {
        id: ids.pau,
        email: "varias@scopelock.test",
        label: "Varias organizaciones",
        detail: "Agencia en Taller Boreal, cliente en Estudio Norte",
        memberships: [
          { organization: boreal, role: "agency", active: true },
          { organization: norte, role: "client", clientId: ids.arrieta, active: true },
        ],
      },
      {
        id: ids.sara,
        email: "sin-acceso@scopelock.test",
        label: "Sin acceso",
        detail: "Ninguna organización activa",
        memberships: [{ organization: norte, role: "agency", active: false }],
      },
    ],
    clients: {
      [ids.norte]: [
        { id: ids.arrieta, name: "Cafés Arrieta" },
        { id: ids.lumbre, name: "Restaurante Lumbre" },
      ],
      [ids.boreal]: [],
    },
    projects: [],
    changes: [],
    events: [],
  };

  const addProject = (id: string, clientId: string, name: string, cents: number, due: string, at: string) => {
    const base = { name, clientId, baseBudgetCents: cents, baseDueDate: due };
    db.projects.push({ id, organizationId: ids.norte, base, budgetCents: cents, dueDate: due });
    db.events.push({ sequence: 1, actorId: ids.nora, occurredAt: at, kind: "project_created", projectId: id, base });
  };

  const addChange = (change: Change, steps: [AuditEvent["kind"], string, string][]) => {
    db.changes.push(change);
    const project = db.projects.find(({ id }) => id === change.projectId);
    if (project && change.status === "approved") {
      project.budgetCents += change.proposal.extraCents;
      project.dueDate = addDays(project.dueDate, change.proposal.extraDays);
    }
    for (const [kind, actorId, occurredAt] of steps) {
      const { reason, ...rest } = change;
      const status = kind === "drafted" ? "draft" : (kind as Change["status"]);
      db.events.push({
        sequence: db.events.filter((event) => event.projectId === change.projectId).length + 1,
        actorId,
        occurredAt,
        kind,
        projectId: change.projectId,
        change: { ...rest, status, ...(status === "rejected" ? { reason } : {}) },
      });
    }
  };

  addProject(ids.tienda, ids.arrieta, "Tienda en línea", 200_000, "2027-05-10", "2026-11-01T09:12:00Z");
  addChange(
    {
      id: ids.fichas,
      projectId: ids.tienda,
      status: "approved",
      proposal: {
        title: "Fichas de producto con origen y tueste",
        scope:
          "Añadir a cada café una ficha con finca, altitud, proceso y perfil de tueste. Incluye la plantilla y la carga de los 24 cafés actuales.",
        extraCents: 35_000,
        extraDays: 3,
      },
    },
    [
      ["drafted", ids.nora, "2026-11-15T10:30:00Z"],
      ["submitted", ids.nora, "2026-11-15T11:05:00Z"],
      ["approved", ids.marcos, "2026-11-16T08:41:00Z"],
    ],
  );
  addChange(
    {
      id: ids.sorteo,
      projectId: ids.tienda,
      status: "rejected",
      reason: "Preferimos lanzar primero la tienda. Lo retomamos después del verano.",
      proposal: {
        title: "Página para el sorteo de primavera",
        scope: "Página temporal con formulario de participación y bases del sorteo.",
        extraCents: 10_000,
        extraDays: 1,
      },
    },
    [
      ["drafted", ids.nora, "2026-11-22T09:00:00Z"],
      ["submitted", ids.nora, "2026-11-22T09:10:00Z"],
      ["rejected", ids.marcos, "2026-11-23T16:20:00Z"],
    ],
  );
  addChange(
    {
      id: ids.suscripcion,
      projectId: ids.tienda,
      status: "submitted",
      proposal: {
        title: "Suscripción mensual de café",
        scope:
          "Permitir que cada persona reciba café de forma periódica.\n\nIncluye elegir cantidad y frecuencia, pausar o cancelar desde la cuenta y los avisos por correo de cada renovación.\n\nNo incluye cambios en la pasarela de pago ni gestión de almacén.",
        extraCents: 64_000,
        extraDays: 8,
      },
    },
    [
      ["drafted", ids.nora, "2026-12-02T12:15:00Z"],
      ["submitted", ids.nora, "2026-12-02T12:40:00Z"],
    ],
  );
  addChange(
    {
      id: ids.idiomas,
      projectId: ids.tienda,
      status: "draft",
      proposal: {
        title: "Versión en inglés",
        scope: "Traducción de catálogo, proceso de compra y páginas legales.",
        extraCents: 48_000,
        extraDays: 5,
      },
    },
    [["drafted", ids.nora, "2026-12-03T15:00:00Z"]],
  );

  addProject(ids.carta, ids.lumbre, "Carta digital y reservas", 145_000, "2027-04-22", "2026-11-10T08:00:00Z");
  addChange(
    {
      id: ids.reservas,
      projectId: ids.carta,
      status: "submitted",
      proposal: {
        title: "Aviso de alérgenos por plato",
        scope: "Mostrar los 14 alérgenos en cada plato y permitir filtrar la carta.",
        extraCents: 0,
        extraDays: 2,
      },
    },
    [
      ["drafted", ids.nora, "2026-12-01T09:30:00Z"],
      ["submitted", ids.nora, "2026-12-01T09:45:00Z"],
    ],
  );

  addProject(ids.catalogo, ids.arrieta, "Catálogo para hostelería", 88_050, "2027-06-30", "2026-12-01T13:25:00Z");
  addChange(
    {
      id: ids.fotografia,
      projectId: ids.catalogo,
      status: "submitted",
      proposal: {
        title: "Sesión de fotografía en el tostadero",
        scope: "Media jornada de fotografía y 20 imágenes retocadas para el catálogo.",
        extraCents: 42_000,
        extraDays: 0,
      },
    },
    [
      ["drafted", ids.nora, "2026-12-04T10:00:00Z"],
      ["submitted", ids.nora, "2026-12-04T10:20:00Z"],
    ],
  );
  return db;
}
