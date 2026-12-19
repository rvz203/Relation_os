import { z } from "zod";
import { correctionSchema } from "../lib/server/messaging";
import { writeFile } from "node:fs/promises";
import { zodToJsonSchema } from "zod-to-json-schema";
import {
  personSchema,
  dateSchema,
  actionSchema,
  flowerSchema,
} from "../lib/server/core";
import { relationshipSchema } from "../lib/server/network";
const paths: Record<string, any> = {};
function add(
  path: string,
  methods: string[],
  summary: string,
  schema?: string,
) {
  for (const method of methods) {
    const post = method === "post";
    const webhook = path === "/sms/webhooks/http";
    const publicRoute = webhook || path === "/auth/login";
    const creation =
      post &&
      [
        "/people",
        "/tags",
        "/relationship-types",
        "/relationships",
        "/important-dates",
        "/actions",
        "/interactions",
        "/reminders",
        "/florists",
      ].includes(path);
    const queued =
      post &&
      [
        "/actions/{id}/send-now",
        "/imports/people",
        "/imports/{id}/commit",
      ].includes(path);
    const success =
      method === "delete" || path === "/people/{id}/archive"
        ? 204
        : queued
          ? 202
          : creation
            ? 201
            : 200;
    const operation: any = {
      summary,
      security: [{ session: [] }],
      responses: {
        [success]: {
          description:
            success === 204
              ? "No content"
              : queued
                ? "Accepted"
                : creation
                  ? "Created"
                  : "Success",
        },
        "400": { description: "Malformed request" },
        "403": { description: "Request forbidden" },
        "429": { description: "Too many requests" },
        "401": { description: "Authentication required" },
        "404": { description: "Missing or inaccessible record" },
        "409": { description: "Version, uniqueness, or idempotency conflict" },
        "422": { description: "Validation error" },
      },
    };
    if (path.includes("{id}"))
      operation.parameters = [
        {
          name: "id",
          in: "path",
          required: true,
          schema: { type: "string", format: "uuid" },
        },
      ];
    if (!publicRoute && ["post", "patch", "delete"].includes(method))
      operation.parameters = [
        ...(operation.parameters ?? []),
        {
          name: "X-CSRF-Token",
          in: "header",
          required: true,
          schema: { type: "string" },
        },
      ];
    if (
      post &&
      ["/people", "/actions", "/actions/{id}/send-now"].includes(path)
    )
      operation.parameters = [
        ...(operation.parameters ?? []),
        {
          name: "Idempotency-Key",
          in: "header",
          required: true,
          schema: { type: "string", minLength: 1, maxLength: 200 },
        },
      ];
    if (method !== "get" && !webhook)
      operation.parameters = [
        ...(operation.parameters ?? []),
        {
          name: "Origin",
          in: "header",
          required: true,
          schema: { type: "string", format: "uri" },
        },
      ];
    if (webhook)
      operation.parameters = ["X-SMS-Timestamp", "X-SMS-Signature"].map(
        (name) => ({
          name,
          in: "header",
          required: true,
          schema: { type: "string" },
        }),
      );
    if (method === "get") {
      const listRoutes = [
        "/people",
        "/tags",
        "/relationship-types",
        "/relationships",
        "/people/{id}/relationships",
        "/people/{id}/timeline",
        "/actions",
        "/important-dates",
        "/reminders",
        "/florists",
        "/notifications",
        "/messages",
      ];
      const filters: Record<string, string[]> = {
        "/people": ["q", "importance", "tag", "tag_id", "active"],
        "/relationships": ["person_id"],
        "/people/{id}/timeline": ["type"],
        "/tags": ["active"],
        "/relationship-types": ["active"],
        "/network": ["center_person_id", "depth", "limit"],
        "/actions": ["person_id", "status", "due_from", "due_to"],
        "/important-dates": ["person_id"],
        "/calendar": ["from", "to"],
        "/dashboard": ["days"],
      };
      const params = [
        ...(filters[path] ?? []),
        ...(listRoutes.includes(path) ? ["limit", "cursor"] : []),
      ];
      for (const name of params) {
        const type =
          name === "limit"
            ? {
                type: "integer",
                minimum: 1,
                maximum: path === "/network" ? 200 : 100,
                default: path === "/network" ? 200 : 30,
              }
            : name === "depth"
              ? { type: "integer", minimum: 1, maximum: 2, default: 1 }
              : name === "days"
                ? { type: "integer", enum: [1, 7, 30], default: 7 }
                : name.endsWith("_id")
                  ? { type: "string", format: "uuid" }
                  : name === "from" || name === "to"
                    ? { type: "string", format: "date" }
                    : name.startsWith("due_")
                      ? { type: "string", format: "date-time" }
                      : { type: "string" };
        operation.parameters = [
          ...(operation.parameters ?? []),
          { name, in: "query", schema: type },
        ];
      }
    }
    if (schema && method === "patch") {
      schema += "Patch";
    }
    if (schema)
      operation.requestBody = {
        required: true,
        content: {
          "application/json": {
            schema: { $ref: "#/components/schemas/" + schema },
          },
        },
      };
    if (post && (path === "/imports/people" || path === "/people/{id}/photo")) {
      operation.requestBody = {
        required: true,
        content: {
          "multipart/form-data": {
            schema: {
              type: "object",
              required: ["file"],
              properties: {
                file: { type: "string", format: "binary" },
                ...(path === "/imports/people"
                  ? { allow_duplicate: { type: "boolean" } }
                  : {}),
              },
            },
          },
        },
      };
    }
    if (path === "/actions/{id}/sms-preview")
      operation.requestBody.required = false;
    (paths[path] ??= {})[method] = operation;
  }
}
add("/auth/login", ["post"], "Sign in with owner credentials", "Login");
paths["/auth/login"].post.security = [];
add("/auth/logout", ["post"], "Revoke the current session");
add(
  "/auth/me",
  ["get"],
  "Current owner and CSRF token; must_change_password gates all private features",
);
add(
  "/operations",
  ["get"],
  "Queue age, worker heartbeat, SMS state/credit and API error counts",
);
add("/auth/password", ["post"], "Change password and revoke all sessions");
add(
  "/settings",
  ["get", "patch"],
  "Workspace timezone, SMS settings and owner phone",
);
add(
  "/people",
  ["get"],
  "Search and cursor pagination: q, importance, tag_id, active, cursor, limit",
);
add("/people", ["post"], "Create a person; Idempotency-Key required", "Person");
add("/people/{id}", ["get"], "Person detail");
add("/people/{id}", ["patch"], "Edit person with version", "Person");
for (const suffix of ["archive", "photo"])
  add(
    "/people/{id}/" + suffix,
    ["post"],
    suffix === "photo"
      ? "Upload multipart file: JPEG, PNG or WebP <=5MB"
      : "Archive and stop future work",
  );
add("/people/{id}/photo", ["get"], "Read an owner-scoped private photo");
for (const suffix of ["relationships", "introduction-path", "timeline"])
  add("/people/{id}/" + suffix, ["get"], "Read " + suffix);
add("/tags", ["get", "post"], "List or create expertise and labels");
add("/tags/{id}", ["patch"], "Edit a tag");
add(
  "/relationship-types",
  ["get", "post"],
  "List or create relationship types",
);
add("/relationship-types/{id}", ["patch"], "Edit a relationship type");
add("/relationships", ["get"], "List relationships");
add("/relationships", ["post"], "Create a typed edge", "Relationship");
add(
  "/relationships/{id}",
  ["patch"],
  "Edit an edge with version",
  "Relationship",
);
add("/relationships/{id}", ["get"], "Read an owned edge");
add("/relationships/{id}", ["delete"], "Archive an edge");
add(
  "/network",
  ["get"],
  "Bounded graph: center_person_id, depth <=2, limit <=200",
);
add("/important-dates", ["get"], "Active occasions, optionally by person_id");
add("/important-dates", ["post"], "Create an occasion", "ImportantDate");
add("/important-dates/{id}", ["get"], "Read an owned occasion");
add(
  "/important-dates/{id}",
  ["patch"],
  "Edit an occasion with version",
  "ImportantDate",
);
add(
  "/important-dates/{id}",
  ["delete"],
  "Disable and cancel dependent future work",
);
add(
  "/calendar",
  ["get"],
  "Computed occurrences and actions: from, to ISO days; <=366 days",
);
add(
  "/actions",
  ["get"],
  "Cursor list: status, person_id, due_from, due_to, cursor, limit",
);
add(
  "/actions",
  ["post"],
  "Create action atomically; Idempotency-Key required",
  "Action",
);
add("/actions/{id}", ["get"], "Action, flower details and SMS state");
add("/actions/{id}", ["patch"], "Edit a pending action with version", "Action");
for (const suffix of ["complete", "cancel", "sms-preview", "send-now"])
  add(
    "/actions/{id}/" + suffix,
    ["post"],
    suffix === "send-now"
      ? "Queue an explicit send with preview_token and Idempotency-Key"
      : "Action " + suffix,
    suffix === "send-now"
      ? "SendNow"
      : suffix === "sms-preview"
        ? "Preview"
        : undefined,
  );
add("/interactions", ["post"], "Record a manual, dated interaction");
add(
  "/reminders",
  ["get", "post"],
  "List or create once/per-occurrence reminders",
);
add("/reminders/{id}", ["get"], "Read an owned reminder");
add("/reminders/{id}", ["patch", "delete"], "Edit or disable a reminder");
add("/florists", ["get", "post"], "List or create florists");
add("/florists/{id}", ["get"], "Read an owned florist");
add("/florists/{id}", ["patch"], "Edit or deactivate with version");
add("/notifications", ["get"], "Recent notifications");
add("/notifications/{id}/read", ["post"], "Mark read");
add("/dashboard", ["get"], "Owner dashboard; days=1,7,30");
add("/messages", ["get"], "Recent outbound intents");
add("/messages/{id}", ["get"], "Owner-only message payload and attempts");
add(
  "/messages/{id}/reconcile",
  ["post"],
  "Reconcile unknown/accepted provider result",
);
add("/imports/template", ["get"], "Download UTF-8 CSV template");
add(
  "/imports/people",
  ["post"],
  "Stage multipart CSV/XLSX file <=5MB/5000 rows; allow_duplicate=true is explicit reimport",
);
add("/imports/{id}", ["get"], "Import preview and row decisions");
add(
  "/imports/{id}/mapping",
  ["patch"],
  "Update mapping, external_references UUID mapping and explicit row decisions; frozen after commit request",
);
add("/imports/{id}/validate", ["post"], "Revalidate staging");
add(
  "/imports/{id}/commit",
  ["post"],
  "Queue an atomic idempotent commit with checksum and poll job status",
  "Commit",
);
add("/imports/{id}/errors", ["get"], "Download safe CSV error report");
add(
  "/sms/webhooks/http",
  ["post"],
  "Provider receipt signed with HMAC SHA256(timestamp + dot + raw body)",
  "Receipt",
);
paths["/sms/webhooks/http"].post.security = [];
const schemas = Object.fromEntries(
  Object.entries({
    Login: z.object({ email: z.string(), password: z.string() }),
    Receipt: z.object({
      client_reference: z.string().uuid(),
      provider_message_id: z.string().max(200).optional(),
      status: z.enum(["accepted", "delivered", "failed"]),
    }),
    Commit: z.object({ checksum: z.string() }),
    Person: personSchema,
    ImportantDate: dateSchema,
    Action: actionSchema,
    Flower: flowerSchema,
    Relationship: relationshipSchema,
    PersonPatch: personSchema.partial().required({ version: true }),
    ImportantDatePatch: dateSchema.partial().required({ version: true }),
    RelationshipPatch: relationshipSchema.partial().required({ version: true }),
    ActionPatch: actionSchema.partial().required({ version: true }),
    Preview: z.object({ correction: correctionSchema.optional() }),
    SendNow: z.object({
      preview_token: z.string(),
      correction: correctionSchema.optional(),
    }),
  }).map(([name, schema]) => [
    name,
    zodToJsonSchema(schema, { target: "openApi3" }),
  ]),
);
await writeFile(
  "docs/openapi.json",
  JSON.stringify(
    {
      openapi: "3.0.3",
      info: {
        title: "Relationship OS API",
        version: "1.1.0",
        description:
          "Generated from the implementation schemas and maintained route catalog. All private records are owner scoped. Mutation responses use a shared error envelope.",
      },
      servers: [{ url: "/api/v1" }],
      paths,
      components: {
        securitySchemes: {
          session: {
            type: "apiKey",
            in: "cookie",
            name: "relationship_session",
          },
        },
        schemas,
      },
    },
    null,
    2,
  ) + "\n",
);
console.log("Generated docs/openapi.json");
