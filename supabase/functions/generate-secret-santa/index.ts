import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { createHandler } from "./handler.js";

Deno.serve(createHandler({
  createClient,
  env: { get: (name: string) => Deno.env.get(name) }
}));
