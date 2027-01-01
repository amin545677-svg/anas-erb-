import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const css = await fs.readFile(path.join(root, 'anas-erp-ui-safe-enhancements.css'), 'utf8');

test('AI Center polish keeps touch layouts, focus visibility and reduced-motion support', () => {
  assert.match(css, /\.anas-ai-workspace-nav button\.is-active[\s\S]*?box-shadow/);
  assert.match(css, /\.anas-ai-action-card[\s\S]*?min-height:118px/);
  assert.match(css, /#anasAiChatLog[\s\S]*?scrollbar-gutter:stable/);
  assert.match(css, /:focus-visible[\s\S]*?outline:3px/);
  assert.match(css, /@media\(prefers-reduced-motion:reduce\)[\s\S]*?transition-duration:\.01ms!important/);
  assert.match(css, /@media\(max-width:420px\)[\s\S]*?grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
});
