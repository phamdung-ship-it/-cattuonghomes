import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);

export function packageVersion(pkg: string): string {
  // @thatopen/fragments does not export ./package.json, so walk up from its entry file.
  let d = dirname(require.resolve(pkg));
  for (let i = 0; i < 5; i++, d = dirname(d)) {
    try {
      const j = JSON.parse(readFileSync(join(d, 'package.json'), 'utf8')) as { name?: string; version?: string };
      if (j.name === pkg && j.version) return j.version;
    } catch { /* not this folder */ }
  }
  return '0.0.0';
}

/** A view is keyed by the major.minor of @thatopen/fragments: the browser must load it with the same line. */
export const fragFormat = () => packageVersion('@thatopen/fragments').split('.').slice(0, 2).join('.');
export const converterVersion = () => `@thatopen/fragments ${packageVersion('@thatopen/fragments')}; web-ifc ${packageVersion('web-ifc')}`;
export const webIfcDir = () => `${dirname(require.resolve('web-ifc')).split('\\').join('/')}/`;
