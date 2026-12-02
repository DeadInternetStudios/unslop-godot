// A project can say it runs a Godot that is newer than the newest class reference in the facts
// (project.godot says 4.8 and the facts end at 4.7.2). A name that is not in the facts may be
// something that version added, so "this does not exist" is not a claim the tool can make.
// Such a finding stays, as advice that says what is missing from the facts and how to settle it.

/** `{ severity, confidence, note, version }` to put on a "not in the API" finding, or null when the facts cover the target. */
export function beyondFacts(facts) {
  const target = facts.target;
  if (!target.beyond) return null;
  return {
    severity: 'advisory',
    confidence: 'judgment',
    version: target.nearest,
    note: ` Godot ${target.label} is newer than the facts, which end at ${target.nearest}, so it may have added this. Run \`check\` with a ${target.label} engine to settle it.`,
  };
}

/** `ctx.report` for a finding that says "not in the API": plain for a covered target, advice for a newer one. */
export function reportMissing(ctx, rule, data) {
  const beyond = beyondFacts(ctx.facts);
  ctx.report(rule, beyond ? { ...data, severity: beyond.severity, confidence: beyond.confidence, message: `${data.message}${beyond.note}` } : data);
}
