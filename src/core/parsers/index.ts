import type { LanguageParser, ParseResult } from '../types';
import { extOf } from '../lang';
import { typescriptParser } from './typescript';
import { pythonParser } from './python';

/**
 * Parser registry. To add a language: implement LanguageParser and register it here.
 * Files whose extension has no parser are shown in the world but marked "unsupported" —
 * CODEVERSE never guesses at structure it cannot parse.
 */
const PARSERS: LanguageParser[] = [typescriptParser, pythonParser];

const BY_EXT = new Map<string, LanguageParser>();
for (const p of PARSERS) for (const e of p.extensions) BY_EXT.set(e, p);

export function parserFor(path: string): LanguageParser | undefined {
  return BY_EXT.get(extOf(path));
}

export function parseFile(path: string, source: string): ParseResult | null {
  const parser = parserFor(path);
  if (!parser) return null;
  try {
    return parser.parse(path, source);
  } catch (err) {
    return {
      imports: [], exports: [], symbols: [], loc: source.split('\n').length,
      errors: [`Parser crashed: ${(err as Error).message}`],
    };
  }
}

export const registeredParsers = PARSERS.map((p) => ({ id: p.id, extensions: p.extensions }));
