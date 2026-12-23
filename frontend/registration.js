export function buildRegistrationPayload(form, eventId, designation) {
  const value = name => String(form.get(name) ?? "").trim();
  if (!eventId || typeof eventId !== "string") throw new TypeError("A published event ID is required.");
  if (!["student", "teacher"].includes(designation)) throw new TypeError("Choose student or teacher designation.");
  const fullName = value("name");
  if (!fullName) throw new TypeError("A full name is required.");
  return {
    p_event_id: eventId,
    p_full_name: fullName.slice(0, 80),
    p_designation: designation,
    p_department: value("department").slice(0, 80),
    p_study_group: value("group").slice(0, 30),
    p_costume: value("costume").slice(0, 60),
    p_comment: value("comment").slice(0, 300)
  };
}
