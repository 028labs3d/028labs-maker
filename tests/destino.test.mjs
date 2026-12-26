import { test } from 'node:test';
import assert from 'node:assert/strict';
import { destinoSeguro } from '../public/destino.js';

test('destino pós-login: aceita só caminho interno (sem open redirect)', () => {
  for (const ok of ['/app.html', '/app.html#/materiais', '/app.html#/historico', '/app?x=1#/calc']) assert.equal(destinoSeguro(ok), ok);
  for (const ruim of ['//evil.com', '/\\evil.com', 'https://evil.com', 'javascript:alert(1)', 'evil.com', '', null, undefined,
    '/%2F%2Fevil.com'.replace('%2F%2F', '//'), '\\\\evil.com', '/\tevil', ' /app.html', '/'.padEnd(300, 'a')]) assert.equal(destinoSeguro(ruim), '/app.html', String(ruim));
});
