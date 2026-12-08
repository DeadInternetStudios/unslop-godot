// Importing this file registers every rule.

import './v-renames.mjs';
import './v-syntax.mjs';
import './facts-rules.mjs';
import './a-bleed.mjs';
import './a-casing.mjs';
import './a-calls.mjs';
import './a-unity.mjs';
import './d-delta.mjs';
import './d-frame.mjs';
import './r-runtime.mjs';
import './t-typing.mjs';
import './t-infer.mjs';
import './t-onready.mjs';
import './t-members.mjs';
import './t-classnames.mjs';
import './t-assert.mjs';
import './s-structure.mjs';
import './v-shaders.mjs';
import './k-saving.mjs';
import './k-json.mjs';
import './k-resources.mjs';
import './r-signals.mjs';
import './i-input.mjs';
import './i-mouse.mjs';
import './l-pause.mjs';
import './l-orphans.mjs';
import './g-audio.mjs';
import './g-polyphony.mjs';
import './n-navigation.mjs';
import './y-physics.mjs';
import './y-scale.mjs';
import './u-ui.mjs';
import './scene-rules.mjs';
import './path-rules.mjs';
import './x-export.mjs';

export { allRules, getRule, idMatches } from './registry.mjs';
