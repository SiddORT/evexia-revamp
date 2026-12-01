// Offline endpoint-only generation; never chains typechecks or release checks.
import { defineConfig } from "orval";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(__dirname, "../..");
const contract = JSON.parse(fs.readFileSync(path.join(__dirname, "openapi.yaml"), "utf8"));
const route = "/v1/auth/doctor-invitation-context";
const input = { target: {
  openapi: contract.openapi,
  info: { ...contract.info, title: "DoctorInvitation" },
  paths: { [route]: contract.paths[route] },
  components: { schemas: Object.fromEntries(
    ["DoctorInvitationContextRequest", "DoctorInvitationContextResponse", "ErrorEnvelope",
      "ErrorDetail", "ErrorField"].filter(name => name in contract.components.schemas)
      .map(name => [name, contract.components.schemas[name]]),
  ) },
} };

export default defineConfig({
  invitationClient: { input, output: {
    target: path.join(root, "lib/api-client-react/src/doctor-invitation-generated/invitation.ts"),
    client: "react-query", mode: "split", baseUrl: "/api", clean: true, prettier: false,
    override: {
      fetch: { includeHttpResponseReturnType: false },
      mutator: { path: path.join(root, "lib/api-client-react/src/custom-fetch.ts"), name: "customFetch" },
    },
  } },
  invitationZod: { input, output: {
    target: path.join(root, "lib/api-zod/src/doctor-invitation-generated/invitation.ts"),
    client: "zod", mode: "split", clean: true, prettier: false,
    override: { zod: { version: 3 } },
  } },
});
