import assert from 'node:assert/strict';

// `expect` mínimo sobre `node:assert`, para os testes trazidos da trama (vitest) rodarem no
// `node --test` (#175). Só os matchers que eles usam, com a semântica do vitest.

/** `actual` tem as chaves de `shape` com os mesmos valores (arrays: mesmo tamanho). */
function matchesObject(actual, shape) {
  if (Array.isArray(shape)) {
    return (
      Array.isArray(actual) &&
      actual.length === shape.length &&
      shape.every((item, i) => matchesObject(actual[i], item))
    );
  }
  if (shape && typeof shape === 'object') {
    return (
      actual !== null &&
      typeof actual === 'object' &&
      Object.keys(shape).every((key) => key in actual && matchesObject(actual[key], shape[key]))
    );
  }
  return Object.is(actual, shape);
}

export function expect(actual) {
  const matchers = (negate) => {
    const check = (ok, message) => assert.ok(negate ? !ok : ok, message);
    return {
      toBe: (expected) =>
        negate ? assert.notStrictEqual(actual, expected) : assert.strictEqual(actual, expected),
      toEqual: (expected) =>
        negate
          ? assert.notDeepStrictEqual(actual, expected)
          : assert.deepStrictEqual(actual, expected),
      toBeNull: () => check(actual === null, `${JSON.stringify(actual)} é null`),
      toContain: (item) =>
        check(actual.includes(item), `${JSON.stringify(actual)} contém ${JSON.stringify(item)}`),
      toBeGreaterThan: (n) => check(actual > n, `${actual} > ${n}`),
      toMatchObject: (shape) =>
        check(
          matchesObject(actual, shape),
          `${JSON.stringify(actual)} casa com ${JSON.stringify(shape)}`
        ),
      toThrow: (expected) => {
        let error = null;
        try {
          actual();
        } catch (e) {
          error = e;
        }
        const message = String(error?.message ?? '');
        const ok =
          error !== null &&
          (expected === undefined ||
            (typeof expected === 'string' ? message.includes(expected) : expected.test(message)));
        check(ok, `lança ${expected ?? 'um erro'} (lançou: ${error ? message : 'nada'})`);
      },
    };
  };
  return { ...matchers(false), not: matchers(true) };
}
