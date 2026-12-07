// Isolated source generation; never invokes builds, checks or runtime startup.
import { defineConfig } from "orval";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(__dirname, "../..");
const contract = JSON.parse(
  fs.readFileSync(path.join(__dirname, "openapi.yaml"), "utf8"),
);
const paths = Object.fromEntries(
  Object.entries(contract.paths).filter(([route]) =>
    route.startsWith("/v1/patient-360/"),
  ),
);
const schemas: Record<string, unknown> = {};
function collect(value: unknown) {
  if (Array.isArray(value)) return value.forEach(collect);
  if (!value || typeof value !== "object") return;
  const record = value as Record<string, unknown>;
  if (
    typeof record.$ref === "string" &&
    record.$ref.startsWith("#/components/schemas/")
  ) {
    const name = record.$ref.split("/").pop()!;
    if (!(name in schemas)) {
      schemas[name] = contract.components.schemas[name];
      collect(schemas[name]);
    }
  }
  Object.values(record).forEach(collect);
}
collect(paths);
const input = {
  target: {
    openapi: contract.openapi,
    info: { ...contract.info, title: "Patient360" },
    paths,
    components: {
      schemas,
      securitySchemes: contract.components.securitySchemes,
    },
  },
};
export default defineConfig({
  patient360Client: {
    input,
    output: {
      target: path.join(
        root,
        "lib/api-client-react/src/patient360-generated/patient360.ts",
      ),
      schemas: path.join(
        root,
        "lib/api-client-react/src/patient360-generated/types",
      ),
      client: "fetch",
      baseUrl: "/api",
      clean: false,
      prettier: false,
      override: {
        fetch: { includeHttpResponseReturnType: false },
        operations: {
          readPatient360Report: { requestOptions: { responseType: "blob" } },
        },
        mutator: {
          path: path.join(root, "lib/api-client-react/src/custom-fetch.ts"),
          name: "customFetch",
        },
      },
    },
  },
  patient360Zod: {
    input,
    output: {
      target: path.join(
        root,
        "lib/api-zod/src/patient360-generated/patient360.ts",
      ),
      client: "zod",
      clean: false,
      prettier: false,
      override: { zod: { version: 3 } },
    },
  },
});
