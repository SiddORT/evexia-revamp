/** Offline-only generation: no package scripts, builds, checks or service hooks. */
import { defineConfig } from "orval";
import path from "path";

function cancellationOnly(spec: any) {
  spec.paths = Object.fromEntries(Object.entries(spec.paths).filter(([key]) =>
    key.startsWith("/v1/admin/order-cancellations/")));
  const names = new Set<string>();
  const visit = (value: any) => {
    if (!value || typeof value !== "object") return;
    const name = value.$ref?.split("#/components/schemas/")[1];
    if (name && !names.has(name)) {
      names.add(name);
      visit(spec.components.schemas[name]);
    }
    Object.values(value).forEach(visit);
  };
  visit(spec.paths);
  spec.components.schemas = Object.fromEntries(Object.entries(spec.components.schemas).filter(([key]) => names.has(key)));
  return spec;
}

export default defineConfig({
  cancellationClient: {
    input: { target: "./openapi.yaml", override: { transformer: cancellationOnly } },
    output: {
      target: "../api-client-react/src/generated/orderCancellation.ts",
      client: "react-query", mode: "single", clean: false, prettier: false, baseUrl: "/api",
      override: {
        fetch: { includeHttpResponseReturnType: false },
        mutator: { path: path.resolve(__dirname, "../api-client-react/src/custom-fetch.ts"), name: "customFetch" },
      },
    },
  },
  cancellationZod: {
    input: { target: "./openapi.yaml", override: { transformer: cancellationOnly } },
    output: {
      target: "../api-zod/src/generated/orderCancellation.ts", client: "zod",
      mode: "single", clean: false, prettier: false,
      override: { zod: { version: 3 } },
    },
  },
});
