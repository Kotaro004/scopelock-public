import SwaggerParser from "@apidevtools/swagger-parser";
import { expect, test } from "vitest";

const api = await SwaggerParser.validate("docs/openapi.yaml");
const uuid = { type: "string", format: "uuid" };
const namedEntity = {
  type: "object",
  additionalProperties: false,
  required: ["id", "name"],
  properties: { id: uuid, name: { type: "string", minLength: 1 } },
};

test("todas las rutas heredan Bearer JWT y solo /me es global", () => {
  expect(api.security).toEqual([{ bearer: [] }]);
  expect(api).toHaveProperty("components.securitySchemes.bearer", {
    type: "http", scheme: "bearer", bearerFormat: "JWT",
  });
  for (const [path, item] of Object.entries(api.paths ?? {})) {
    if (path !== "/me") expect(path).toMatch(/^\/organizations\/\{orgId\}\//);
    for (const [method, operation] of Object.entries(item ?? {})) {
      if (method === "parameters") continue;
      expect(operation).not.toHaveProperty("security");
      expect(operation).toHaveProperty("responses.401");
      if (path !== "/me") expect(operation).toHaveProperty("responses.404");
    }
  }
});

test("GET /me admite cero membresías y exige clientId solo para client", () => {
  const me = api.paths?.["/me"];
  expect(Object.keys(me ?? {})).toEqual(["get"]);
  expect(me?.get).not.toHaveProperty("responses.404");
  expect(me?.get).toHaveProperty(["responses", "200", "content", "application/json", "schema"], {
    type: "object",
    additionalProperties: false,
    required: ["userId", "memberships"],
    properties: {
      userId: expect.objectContaining(uuid),
      memberships: {
        type: "array",
        description: expect.any(String),
        items: {
          oneOf: [
            {
              type: "object",
              additionalProperties: false,
              required: ["organization", "role"],
              properties: { organization: namedEntity, role: { type: "string", enum: ["agency"] } },
            },
            {
              type: "object",
              additionalProperties: false,
              required: ["organization", "role", "clientId"],
              properties: {
                organization: namedEntity,
                role: { type: "string", enum: ["client"] },
                clientId: uuid,
              },
            },
          ],
        },
      },
    },
  });
});

test("el directorio de agency solo devuelve id y nombre en la organización indicada", () => {
  const clients = api.paths?.["/organizations/{orgId}/clients"];
  expect(clients?.parameters).toEqual([{ name: "orgId", in: "path", required: true, schema: uuid }]);
  expect(clients?.get).toHaveProperty(["responses", "200", "content", "application/json", "schema"], {
    type: "array", items: namedEntity,
  });
  expect(clients?.get).toMatchObject({
    description: expect.stringContaining("agency"),
    responses: {
      401: { description: expect.stringMatching(/^unauthorized/) },
      403: { description: expect.stringMatching(/^forbidden/) },
      404: { description: expect.stringMatching(/^not_found/) },
    },
  });
});
