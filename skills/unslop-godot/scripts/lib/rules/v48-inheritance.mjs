// tools/engine-agree.mjs V017: 4.7.2 loads "extends LocalBase" where LocalBase
// belongs to this class. 4.8 says "Could not find base class". A sibling base
// and the explicit global name TreeInventory.LocalBase both load on 4.8.
import { compareVersions } from '../facts.mjs';
import { defineRule } from './registry.mjs';
import { backtick } from './util.mjs';

defineRule({
  id: 'V017',
  family: 'V',
  title: 'Class extends its own inner class by local name',
  severity: 'error',
  confidence: 'high',
  tier: 'manual',
  summary: 'An extends clause looks up a base declared inside the very class that needs it. Godot 4.8 no longer searches that scope.',
  why: 'Godot 4.8 resolves the base before looking inside the class being defined. The inner class can be in plain sight and still give “Could not find base class”. A sibling declared in the enclosing scope is accessible.',
  check(ctx, rule) {
    if (ctx.project.config.isGodot3 || compareVersions(ctx.facts.answeredFor, '4.8') < 0) return;
    function inspect(model) {
      for (const inner of model.inner.values()) inspect(inner);
      const base = model.extendsDecl;
      if (base?.kind !== 'class' || !base.tok) return;
      const name = base.value.split('.')[0];
      if (!model.inner.has(name) || ctx.facts.hasClass(name) || ctx.project.autoloads.has(name)) return;
      // The enclosing scope or a global class can supply a base of the same name.
      if (ctx.resolver.findClassModel(name, model.parent)) return;
      ctx.report(rule, {
        node: base.tok,
        message: `Godot 4.8 cannot resolve ${backtick('extends ' + base.value)} here. ${backtick(name)} is declared inside the class that extends it.`,
        fix: { tier: 'manual', note: `Move ${backtick(name)} into a separate script and extend it by path.${model.parent ? ' You can also move it next to this class in the enclosing scope.' : ''}` },
        facts: { base: base.value, changedIn: '4.8' },
        docs: ['https://docs.godotengine.org/en/4.8/tutorials/migrating/upgrading_to_godot_4.8.html#behavior-changes'],
      });
    }
    inspect(ctx.model);
  },
});
