What does this change, and why?

A new or changed rule:

- [ ] The fixtures came first: a `bad` file with `#~` markers on the lines that must be found, and a `good` file that must stay silent. I ran `node --test tests/rules.test.mjs` before writing the rule and it failed.
- [ ] A claim about the engine has a run behind it: a probe in `tools/probes/`, or `node tools/engine-agree.mjs <ID>`. The version and the result are in the rule's comment.
- [ ] A fix has its `.fixed` file, and a second run of `fix` changes nothing.
- [ ] `node tools/build-catalog.mjs` leaves nothing changed.

Always:

- [ ] `npm test` passes.
- [ ] No dependency, and no text copied from the Godot documentation.
