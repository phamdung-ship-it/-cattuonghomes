import { ValidationPipe, type Type } from '@nestjs/common';

// Named per parameter: the APIs run on tsx and esbuild, which emit no decorator metadata, so a global
// pipe could not see the DTO type and would let every body through unchecked.
export const body = (type: Type) => new ValidationPipe({ expectedType: type, whitelist: true, forbidNonWhitelisted: true, transform: true });

export const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value);
/** For a textarea: like `trim` inside each line, but the line breaks a person typed stay (at most one blank line). */
export const lines = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().replace(/[^\S\n]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n') : value);
export const code = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toUpperCase() : value);
