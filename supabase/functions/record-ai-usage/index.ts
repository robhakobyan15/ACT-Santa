import { createAIUsageHandler } from "./handler.js";

Deno.serve(createAIUsageHandler({ env: name => Deno.env.get(name), fetchImpl: fetch }));
