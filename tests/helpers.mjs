// Shared paths and small helpers for the test files.

import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const SKILL = join(ROOT, 'skills', 'unslop-godot');
export const LIB = join(SKILL, 'scripts', 'lib');
export const CLI = join(SKILL, 'scripts', 'unslop.mjs');
export const FIXTURES = join(ROOT, 'tests', 'fixtures');

export const lib = (rel) => import(join(LIB, rel));
