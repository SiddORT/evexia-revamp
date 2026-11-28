// Scoped offline generation only; no build, typecheck or validation wrapper.
import { defineConfig } from "orval";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(__dirname, "../..");
const contract = JSON.parse(fs.readFileSync(path.join(__dirname, "openapi.yaml"), "utf8"));
const routes = Object.keys(contract.paths).filter((route) =>
  ["/v1/auth/login", "/v1/auth/me", "/v1/auth/refresh", "/v1/auth/set-password",
   "/v1/admin/reporting/invitations/{kind}/{record_id}", "/v1/admin/reporting/activity",
   "/v1/admin/reporting/emails", "/v1/admin/reporting/users",
   "/v1/admin/reporting/sessions", "/v1/admin/reporting/events",
   "/v1/admin/reporting/sessions/export", "/v1/admin/reporting/events/export"].includes(route)
  || route === "/v1/admin/email-templates" || route.startsWith("/v1/admin/email-templates/"));
const schemas: Record<string, unknown> = {};
function collect(value: unknown) {
  if (Array.isArray(value)) return value.forEach(collect);
  if (!value || typeof value !== "object") return;
  const record = value as Record<string, unknown>;
  if (typeof record.$ref === "string" && record.$ref.startsWith("#/components/schemas/")) {
    const name = record.$ref.split("/").pop()!;
    if (!(name in schemas)) {
      schemas[name] = contract.components.schemas[name];
      collect(schemas[name]);
    }
  }
  Object.values(record).forEach(collect);
}
routes.forEach((route) => collect(contract.paths[route]));
const input = { target: {
  openapi: contract.openapi, info: { ...contract.info, title: "DoctorAccess" },
  paths: Object.fromEntries(routes.map((route) => [route, contract.paths[route]])),
  components: { schemas, securitySchemes: contract.components.securitySchemes },
} };
export default defineConfig({
  doctorAccessClient: { input, output: {
    target: path.join(root, "lib/api-client-react/src/doctor-access-generated/access.ts"),
    client: "react-query", mode: "split", baseUrl: "/api", clean: true, prettier: false,
    override: {
      fetch: { includeHttpResponseReturnType: false },
      mutator: { path: path.join(root, "lib/api-client-react/src/custom-fetch.ts"), name: "customFetch" },
    },
  } },
  doctorAccessZod: { input, output: {
    target: path.join(root, "lib/api-zod/src/doctor-access-generated/access.ts"),
    client: "zod", mode: "split", clean: true, prettier: false,
    override: { zod: { version: 3 } },
  } },
});
