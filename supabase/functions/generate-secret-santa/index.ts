import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

Deno.serve(async (request) => {
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });

  const authHeader = request.headers.get("Authorization");
  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

  const authClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader ?? "" } }
  });
  const { data: { user }, error: userError } = await authClient.auth.getUser();
  if (userError || !user) return new Response("Unauthorized", { status: 401 });

  const service = createClient(supabaseUrl, serviceRoleKey);
  const { data: role } = await service.from("user_roles").select("role").eq("user_id", user.id).maybeSingle();
  if (!role || !["organizer", "admin"].includes(role.role)) {
    return new Response("Forbidden", { status: 403 });
  }

  const { eventId, restart, finalize } = await request.json();
  if (!eventId) return new Response("eventId is required", { status: 400 });

  const { data, error } = await authClient.rpc("generate_secret_santa", {
    p_event_id: eventId,
    p_restart: Boolean(restart),
    p_finalize: Boolean(finalize)
  });
  if (error) {
    const status = /Unauthorized/.test(error.message) ? 401 : /Forbidden/.test(error.message) ? 403 : 409;
    return new Response(error.message, { status });
  }
  return new Response(JSON.stringify(data), {
    status: 200,
    headers: { "Content-Type": "application/json" }
  });
});
