/** Core, renderer-independent data model for CODEVERSE. */

export type Lang = 'typescript' | 'javascript' | 'python' | 'json' | 'markdown' | 'style' | 'other';

export type ImportKind = 'static' | 'dynamic' | 'require' | 'reexport';

export interface ImportRef {
  /** Module specifier exactly as written in source. */
  source: string;
  /** Imported binding names ('*' for namespace, 'default' for default). */
  names: string[];
  kind: ImportKind;
  /** True when the import only brings in types (erased at runtime). */
  typeOnly: boolean;
  line: number;
}

export type SymbolKind = 'function' | 'class' | 'method' | 'variable' | 'interface' | 'type' | 'enum';

export interface SymbolInfo {
  name: string;
  kind: SymbolKind;
  line: number;
  exported: boolean;
  /** Enclosing class, for methods. */
  parent?: string;
}

export interface ParseResult {
  imports: ImportRef[];
  exports: string[];
  symbols: SymbolInfo[];
  loc: number;
  errors: string[];
  /** Python: file contains `if __name__ == "__main__":`. */
  hasMainGuard?: boolean;
}

export interface LanguageParser {
  id: string;
  langs: Lang[];
  extensions: string[];
  parse(path: string, source: string): ParseResult;
}

export type AnalysisStatus = 'parsed' | 'unsupported' | 'skipped-size' | 'skipped-limit' | 'fetch-failed' | 'parse-error';

export interface FileNode {
  path: string;
  name: string;
  dir: string;
  ext: string;
  lang: Lang;
  size: number;
  loc: number;
  status: AnalysisStatus;
  imports: ImportRef[];
  exports: string[];
  symbols: SymbolInfo[];
  errors: string[];
  hasMainGuard: boolean;
}

export interface Edge {
  from: string;
  to: string;
  names: string[];
  typeOnly: boolean;
  kind: ImportKind;
}

export interface ExternalDep {
  name: string;
  builtin: boolean;
  importers: string[];
}

export interface UnresolvedImport {
  from: string;
  source: string;
}

export interface RepoMeta {
  owner: string;
  name: string;
  branch: string;
  description?: string;
  stars?: number;
  htmlUrl?: string;
  /** 'github' for live repos, 'bundled' for the offline demo. */
  origin: 'github' | 'bundled';
}

export interface RepoGraph {
  repo: RepoMeta;
  files: Record<string, FileNode>;
  /** Stable ordering of file paths (sorted). */
  order: string[];
  edges: Edge[];
  externals: ExternalDep[];
  unresolved: UnresolvedImport[];
  /** Paths found in package.json main/module/bin/exports, or pyproject scripts. */
  manifestEntries: string[];
  notes: string[];
  truncated: boolean;
  generatedAt: string;
}

export interface AnalysisInput {
  repo: RepoMeta;
  /** All tree entries (blobs) with sizes. */
  tree: { path: string; size: number }[];
  /** Source contents, for files that were fetched. */
  contents: Record<string, string>;
  /** Status overrides for files that were intentionally not fetched. */
  statuses: Record<string, AnalysisStatus>;
  notes?: string[];
  truncated?: boolean;
}

export interface Progress {
  phase: 'metadata' | 'tree' | 'fetch' | 'parse' | 'graph' | 'done';
  done: number;
  total: number;
  message: string;
}
