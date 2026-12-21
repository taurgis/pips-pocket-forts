import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { ShaderChunk } from 'three';
import { installToonShading } from '../src/render/materials.js';

function collectJsFiles(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) collectJsFiles(full, out);
    else if (entry.endsWith('.js')) out.push(full);
  }
  return out;
}

test('installToonShading uses material.diffuseColor and keeps specular as a no-op', () => {
  installToonShading();
  const chunk = ShaderChunk.lights_physical_pars_fragment;
  const start = chunk.indexOf('void RE_Direct_Toon');
  assert.ok(start >= 0, 'RE_Direct_Toon is installed');
  const toonBlock = chunk.slice(start);
  assert.ok(toonBlock.includes('BRDF_Lambert( material.diffuseColor )'), 'toon diffuse reads material.diffuseColor');
  assert.ok(toonBlock.includes('material.diffuseColor * 0.35'), 'toon rim reads material.diffuseColor');
  assert.equal(toonBlock.includes('material.diffuseContribution'), false, 'no metalness-reduced diffuseContribution in toon shader');
  assert.match(toonBlock, /void RE_IndirectSpecular_Toon\([^)]*\)\s*\{\s*\}/, 'RE_IndirectSpecular_Toon stays a no-op');
});

test('src/render contains zero metallic (metalness > 0) or glossy (roughness < 0.8) materials', () => {
  const files = collectJsFiles(new URL('../src/render', import.meta.url).pathname);
  const violations = [];
  const metalRe = /\bmetalness\s*:\s*([0-9]*\.?[0-9]+)/g;
  const roughRe = /\broughness\s*:\s*([0-9]*\.?[0-9]+)/g;
  for (const file of files) {
    const content = readFileSync(file, 'utf8');
    const rel = file.slice(file.indexOf('src/render'));
    for (const match of content.matchAll(metalRe)) {
      if (Number(match[1]) > 0) violations.push(`${rel}: metalness: ${match[1]}`);
    }
    for (const match of content.matchAll(roughRe)) {
      if (Number(match[1]) < 0.8) violations.push(`${rel}: roughness: ${match[1]}`);
    }
  }
  assert.deepEqual(violations, [], `unexpected metallic/glossy materials:\n${violations.join('\n')}`);
});
