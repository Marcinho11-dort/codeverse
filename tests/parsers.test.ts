import { describe, expect, it } from 'vitest';
import { parseTypeScript } from '../src/core/parsers/typescript';
import { maskPython, parsePython } from '../src/core/parsers/python';
import { parseFile } from '../src/core/parsers';

describe('TypeScript/JavaScript parser', () => {
  it('extracts imports of every form', () => {
    const r = parseTypeScript('a.ts', `
import React, { useState as uS } from 'react';
import * as path from 'node:path';
import type { Foo } from './types';
import { type Bar, type Baz } from './types2';
import './side-effect.css';
export { helper } from './helper';
export * from './all';
const lazy = () => import('./lazy');
const fs = require('fs');
`);
    const bySrc = Object.fromEntries(r.imports.map((i) => [i.source, i]));
    expect(bySrc['react'].names).toEqual(['default', 'useState']);
    expect(bySrc['node:path'].names).toEqual(['*']);
    expect(bySrc['./types'].typeOnly).toBe(true);
    expect(bySrc['./types2'].typeOnly).toBe(true);
    expect(bySrc['./side-effect.css'].names).toEqual([]);
    expect(bySrc['./helper'].kind).toBe('reexport');
    expect(bySrc['./all'].kind).toBe('reexport');
    expect(bySrc['./lazy'].kind).toBe('dynamic');
    expect(bySrc['fs'].kind).toBe('require');
    expect(r.exports).toContain('helper');
  });

  it('extracts symbols, exports and class methods', () => {
    const r = parseTypeScript('b.tsx', `
export function App() { return <div/>; }
export default class Store { get(){} set(v: number){} }
export const useThing = () => 1;
const internal = 5;
export interface Props { a: string }
export type Id = string;
export enum Color { Red }
`);
    const names = r.symbols.map((s) => `${s.kind}:${s.parent ? s.parent + '.' : ''}${s.name}`);
    expect(names).toEqual(expect.arrayContaining(['function:App', 'class:Store', 'method:Store.get', 'method:Store.set', 'function:useThing', 'variable:internal', 'interface:Props', 'type:Id', 'enum:Color']));
    expect(r.exports).toEqual(expect.arrayContaining(['App', 'Store', 'default', 'useThing', 'Props', 'Id', 'Color']));
    expect(r.exports).not.toContain('internal');
    expect(r.errors).toEqual([]);
  });

  it('handles CommonJS exports', () => {
    const r = parseTypeScript('c.js', `const x = require('./x'); module.exports = x; exports.foo = 1;`);
    expect(r.exports).toEqual(expect.arrayContaining(['default', 'foo']));
  });

  it('reports syntax errors without throwing', () => {
    const r = parseTypeScript('bad.ts', 'export function ( {');
    expect(r.errors.length).toBeGreaterThan(0);
  });

  it('counts non-blank lines', () => {
    expect(parseTypeScript('d.ts', 'a\n\n b\n\n').loc).toBe(2);
  });
});

describe('Python parser', () => {
  it('masks strings and comments while preserving line count', () => {
    const src = 'x = "import os"  # import sys\ny = """\nimport re\n"""\n';
    const masked = maskPython(src);
    expect(masked.split('\n').length).toBe(src.split('\n').length);
    expect(masked).not.toMatch(/import/);
  });

  it('extracts imports including multi-line and relative forms', () => {
    const r = parsePython('pkg/mod.py', `
import os, sys as system
import a.b.c
from . import sibling
from ..core import (
    Engine,
    run as go,
)
from .utils.text import slug
"""
import notreal
"""
`);
    const srcs = r.imports.map((i) => i.source);
    expect(srcs).toEqual(['os', 'sys', 'a.b.c', '.', '..core', '.utils.text']);
    expect(r.imports.find((i) => i.source === '..core')!.names).toEqual(['Engine', 'run']);
    expect(r.imports.find((i) => i.source === '.')!.names).toEqual(['sibling']);
  });

  it('extracts functions, classes, methods and main guard', () => {
    const r = parsePython('app.py', `
@decorator
def public(a, b):
    def inner():
        pass
    return a

async def fetch():
    pass

def _private():
    pass

class Service(Base):
    def __init__(self):
        pass
    async def handle(self, req):
        pass

VERSION = "1.0"

if __name__ == "__main__":
    public(1, 2)
`);
    const names = r.symbols.map((s) => `${s.kind}:${s.parent ? s.parent + '.' : ''}${s.name}`);
    expect(names).toEqual(['function:public', 'function:fetch', 'function:_private', 'class:Service', 'method:Service.__init__', 'method:Service.handle', 'variable:VERSION']);
    expect(r.exports).toEqual(['public', 'fetch', 'Service', 'VERSION']);
    expect(r.hasMainGuard).toBe(true);
  });

  it('honours __all__', () => {
    const r = parsePython('m.py', `__all__ = ["a"]\ndef a(): pass\ndef b(): pass\n`);
    expect(r.exports).toEqual(['a']);
    expect(r.symbols.find((s) => s.name === 'b')!.exported).toBe(false);
  });
});

describe('parser registry', () => {
  it('returns null for unsupported languages instead of guessing', () => {
    expect(parseFile('main.go', 'package main')).toBeNull();
    expect(parseFile('x.py', 'import os')).not.toBeNull();
  });
});
