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

  if (finalize) {
    const { data: pending, error: pendingError } = await service
      .from("santa_assignments")
      .select("id")
      .eq("event_id", eventId)
      .eq("finalized", false);
    if (pendingError) return new Response(pendingError.message, { status: 500 });
    if (!pending?.length) return new Response("Generate assignments before finalizing", { status: 409 });
    const { error } = await service
      .from("santa_assignments")
      .update({ finalized: true })
      .eq("event_id", eventId)
      .eq("finalized", false);
    if (error) return new Response(error.message, { status: 500 });
    await service.from("audit_logs").insert({
      actor_id: user.id,
      action: "secret_santa_finalize",
      entity: "event",
      entity_id: eventId
    });
    return new Response(JSON.stringify({ finalized: true }), {
      status: 200,
      headers: { "Content-Type": "application/json" }
    });
  }

  const { data: participants, error: participantError } = await service
    .from("santa_participants")
    .select("user_id")
    .eq("event_id", eventId)
    .eq("active", true);
  if (participantError) return new Response(participantError.message, { status: 500 });
  if (!participants || participants.length < 2) return new Response("At least two participants are required", { status: 400 });

  const ids = participants.map((participant) => participant.user_id);
  const { data: exclusions } = await service
    .from("santa_exclusions")
    .select("giver_id, recipient_id")
    .eq("event_id", eventId);
  const blocked = new Set((exclusions ?? []).map((item) => `${item.giver_id}:${item.recipient_id}`));

  for (let attempt = 0; attempt < 500; attempt++) {
    const shuffled = [...ids];
    for (let index = shuffled.length - 1; index > 0; index--) {
      const swap = crypto.getRandomValues(new Uint32Array(1))[0] % (index + 1);
      [shuffled[index], shuffled[swap]] = [shuffled[swap], shuffled[index]];
    }
    const valid = shuffled.every((recipient, index) =>
      ids[index] !== recipient && !blocked.has(`${ids[index]}:${recipient}`)
    );
    if (valid) {
      if (restart) {
        await service.from("santa_assignments").delete().eq("event_id", eventId).eq("finalized", false);
      }
      const rows = ids.map((giver, index) => ({
        event_id: eventId,
        giver_id: giver,
        recipient_id: shuffled[index],
        finalized: false
      }));
      const { error } = await service.from("santa_assignments").insert(rows);
      if (error) return new Response(error.message, { status: 500 });
      await service.from("audit_logs").insert({
        actor_id: user.id,
        action: restart ? "secret_santa_restart" : "secret_santa_generate",
        entity: "event",
        entity_id: eventId
      });
      return new Response(JSON.stringify({ assignmentsCreated: rows.length }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    }
  }
  return new Response("Could not create a valid matching after 500 attempts", { status: 409 });
});
