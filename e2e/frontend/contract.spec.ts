import SwaggerParser from "@apidevtools/swagger-parser";
import { expect, test } from "@playwright/test";
import { formatMoney } from "../../src/client/format";
import { createFixtures, ids, type MockDb } from "../../src/client/mock/fixtures";
import { createMockFetch, mockToken } from "../../src/client/mock/server";
import { type ApiError, createRestClient } from "../../src/client/rest";
import { parseEuros } from "../../src/client/validation";

/** Comprueba sin navegador que cliente REST y mock cumplen docs/openapi.yaml. */

type Schema = {
  type?: string;
  format?: string;
  enum?: unknown[];
  pattern?: string;
  minLength?: number;
  maxLength?: number;
  minimum?: number;
  maximum?: number;
  required?: string[];
  properties?: Record<string, Schema>;
  additionalProperties?: boolean;
  items?: Schema;
  oneOf?: Schema[];
};
type Body = { content?: { "application/json": { schema: Schema } } };
type Operation = { operationId: string; requestBody?: Body; responses: Record<string, Body> };

const FORMATS: Record<string, RegExp> = {
  uuid: /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i,
  date: /^\d{4}-\d{2}-\d{2}$/,
  "date-time": /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/,
};

/** Cubre las palabras clave que usa el contrato y falla si aparece un formato nuevo. */
function violations(schema: Schema, value: unknown, at = "$"): string[] {
  if (schema.oneOf) {
    const matches = schema.oneOf.filter((option) => !violations(option, value, at).length).length;
    return matches === 1 ? [] : [`${at}: cumple ${matches} variantes`];
  }
  if (schema.enum && !schema.enum.includes(value)) return [`${at}: fuera de enum`];
  switch (schema.type) {
    case "array":
      return Array.isArray(value)
        ? value.flatMap((item, index) => violations(schema.items!, item, `${at}[${index}]`))
        : [`${at}: no es lista`];
    case "object": {
      if (typeof value !== "object" || value === null) return [`${at}: no es objeto`];
      const properties = schema.properties ?? {};
      return [
        ...(schema.required ?? []).filter((key) => !(key in value)).map((key) => `${at}.${key}: falta`),
        ...Object.entries(value).flatMap(([key, item]) =>
          properties[key]
            ? violations(properties[key], item, `${at}.${key}`)
            : schema.additionalProperties === false
              ? [`${at}.${key}: sobra`]
              : [],
        ),
      ];
    }
    case "integer":
      return Number.isInteger(value) &&
        (value as number) >= (schema.minimum ?? -Infinity) &&
        (value as number) <= (schema.maximum ?? Infinity)
        ? []
        : [`${at}: entero no válido`];
    case "string": {
      if (typeof value !== "string") return [`${at}: no es texto`];
      const format = schema.format && FORMATS[schema.format];
      if (schema.format && !format) return [`${at}: formato ${schema.format} sin comprobar`];
      const valid =
        value.length >= (schema.minLength ?? 0) &&
        value.length <= (schema.maxLength ?? Infinity) &&
        (!schema.pattern || new RegExp(schema.pattern).test(value)) &&
        (!format || format.test(value));
      return valid ? [] : [`${at}: texto no válido`];
    }
    default:
      return [`${at}: tipo ${schema.type} sin comprobar`];
  }
}

async function setup() {
  const api = await SwaggerParser.dereference("docs/openapi.yaml");
  expect(api.info.version).toBe("0.2.0");
  const operations = Object.entries(api.paths ?? {}).flatMap(([path, item]) =>
    Object.entries(item ?? {})
      .filter(([method]) => method !== "parameters")
      .map(([method, operation]) => ({
        method: method.toUpperCase(),
        pattern: new RegExp(`^/api/v1${path.replace(/\{\w+\}/g, "[^/]+")}$`),
        operation: operation as unknown as Operation,
      })),
  );

  let db: MockDb = createFixtures();
  const serve = createMockFetch({ read: () => structuredClone(db), write: (next) => (db = structuredClone(next)) });
  const seen = new Set<string>();
  const problems: string[] = [];

  const checked: typeof fetch = async (input, init) => {
    const match = operations.find(
      ({ method, pattern }) => method === init?.method && pattern.test(String(input)),
    )?.operation;
    if (!match) throw new Error(`Fuera de contrato: ${init?.method} ${String(input)}`);
    const response = await serve(input, init);
    const responseSchema = (match.responses[response.status] ?? match.responses.default)?.content?.["application/json"]
      .schema;
    const requestSchema = match.requestBody?.content?.["application/json"].schema;
    if (!match.responses[response.status]) problems.push(`${match.operationId}: estado ${response.status} sin declarar`);
    if (Boolean(requestSchema) !== Boolean(init?.body)) problems.push(`${match.operationId}: cuerpo inesperado`);
    if (response.ok) seen.add(match.operationId);
    if (response.ok && requestSchema) {
      problems.push(...violations(requestSchema, JSON.parse(String(init?.body))).map((v) => `${match.operationId} ${v}`));
    }
    problems.push(
      ...violations(responseSchema!, await response.clone().json()).map((v) => `${match.operationId} ${v}`),
    );
    return response;
  };

  const as = (userId: string) => createRestClient({ getAccessToken: async () => mockToken(userId), fetch: checked });
  const finish = () => ({ problems, seen: [...seen].sort(), all: operations.map((o) => o.operation.operationId).sort() });
  return { as, finish };
}

const statusOf = (promise: Promise<unknown>) =>
  promise.then(
    () => 200,
    (error: ApiError) => error.status,
  );

test("cliente y mock recorren todas las operaciones con cuerpos y respuestas válidos", async () => {
  const { as, finish } = await setup();
  const agency = as(ids.nora);
  const client = as(ids.marcos);
  for (const user of [ids.nora, ids.marcos, ids.pau, ids.sara]) await as(user).getMe();
  const [first] = await agency.listClients(ids.norte);
  const project = await agency.createProject(ids.norte, {
    name: "Ejemplo",
    clientId: first!.id,
    baseBudgetCents: 200_000,
    baseDueDate: "2027-05-10",
  });
  const propose = async (extraCents: number, extraDays: number) => {
    const change = await agency.createChange(ids.norte, project.id, { title: "T", scope: "S", extraCents, extraDays });
    expect(await statusOf(client.decideChange(ids.norte, project.id, change.id, { decision: "approved" }))).toBe(404);
    await agency.submitChange(ids.norte, project.id, change.id);
    return change.id;
  };

  const accepted = await propose(35_000, 3);
  await client.decideChange(ids.norte, project.id, accepted, { decision: "approved" });
  const refused = await propose(10_000, 1);
  await client.decideChange(ids.norte, project.id, refused, { decision: "rejected", reason: "No ahora" });
  expect(await client.getProject(ids.norte, project.id)).toMatchObject({ budgetCents: 235_000, dueDate: "2027-05-13" });

  for (const user of [agency, client]) {
    for (const { id } of await user.listProjects(ids.norte)) {
      await user.listChanges(ids.norte, id);
      await user.listEvents(ids.norte, id);
    }
  }
  const { problems, seen, all } = finish();
  expect(problems).toEqual([]);
  expect(seen).toEqual(all);
});

test("el mock aísla cuentas y devuelve los errores del contrato", async () => {
  const { as, finish } = await setup();
  const agency = as(ids.nora);
  const client = as(ids.marcos);
  const stranger = as(ids.ines);
  const approve = { decision: "approved" } as const;

  expect(await statusOf(as("nadie").getMe())).toBe(401);
  expect(await statusOf(agency.getProject(ids.norte, "no-es-uuid"))).toBe(400);
  expect(await statusOf(client.listClients(ids.norte))).toBe(403);
  expect(await statusOf(agency.decideChange(ids.norte, ids.tienda, ids.suscripcion, approve))).toBe(403);
  expect(await statusOf(client.submitChange(ids.norte, ids.tienda, ids.suscripcion))).toBe(403);
  expect(await statusOf(stranger.getProject(ids.norte, ids.tienda))).toBe(404);
  expect(await statusOf(stranger.decideChange(ids.norte, ids.tienda, ids.suscripcion, approve))).toBe(404);
  expect(await statusOf(agency.listProjects(ids.boreal))).toBe(404);
  expect(await statusOf(as(ids.sara).listProjects(ids.norte))).toBe(404);
  expect(await statusOf(agency.submitChange(ids.norte, ids.tienda, ids.fichas))).toBe(409);
  expect(
    await statusOf(agency.createChange(ids.norte, ids.tienda, { title: " ", scope: "S", extraCents: -1, extraDays: 1.5 })),
  ).toBe(422);

  const twice = await Promise.all([
    statusOf(client.decideChange(ids.norte, ids.tienda, ids.suscripcion, approve)),
    statusOf(client.decideChange(ids.norte, ids.tienda, ids.suscripcion, approve)),
  ]);
  expect(twice.sort()).toEqual([200, 409]);

  const visible = await client.listEvents(ids.norte, ids.tienda);
  expect(visible.some((event) => event.change?.id === ids.idiomas)).toBe(false);
  expect(finish().problems).toEqual([]);
});

test("los importes se convierten y muestran sin perder céntimos", () => {
  const cases: [string, number][] = [
    ["2.000", 200_000],
    ["1.250,50", 125_050],
    ["1250.5", 125_050],
    ["0", 0],
    ["19,99 €", 1999],
    ["90.071.992.547.409,91", Number.MAX_SAFE_INTEGER],
  ];
  for (const [input, cents] of cases) expect(parseEuros(input), input).toBe(cents);
  for (const input of ["", "-1", "1,234", "1.00,5", "abc", "90.071.992.547.409,92"]) {
    expect(typeof parseEuros(input), input).toBe("string");
  }
  expect(formatMoney(Number.MAX_SAFE_INTEGER).replace(/\s/g, " ")).toBe("90.071.992.547.409,91 €");
  expect(formatMoney(5).replace(/\s/g, " ")).toBe("0,05 €");
});
