import { readFile, writeFile } from "node:fs/promises";

/**
 * A generation-only copy of the Effect contract; runtime contracts remain authoritative.
 */
const spec = JSON.parse(await readFile("generated/openapi.json", "utf-8"));

spec.info.title = "Template API";
spec.info.description = "API reference derived from the template's Effect endpoint contracts.";

for (const [path, item] of Object.entries(spec.paths)) {
  for (const [verb, operation] of Object.entries(item)) {
    if (!operation.operationId) {
      continue;
    }

    const [group, method] = operation.operationId.split(".");
    operation["x-fern-sdk-group-name"] = group;
    operation["x-fern-sdk-method-name"] = method;
    operation["x-fern-availability"] = "generally-available";
    operation.summary ??= `${verb.toUpperCase()} ${path}`;
    operation.description ??= `${verb.toUpperCase()} ${path}`;
  }
}

await writeFile("generated/forge-input.json", `${JSON.stringify(spec, null, 2)}\n`);
