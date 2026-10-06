// Every package the project's own code imports has to be named in
// package.json. A package that is only there because another one brought it
// (esbuild through Vite, for one) is found or not depending on how npm lays
// out node_modules, which differs between npm 10 and npm 11.
import { readdirSync, readFileSync } from 'node:fs';
import { builtinModules } from 'node:module';
import { extname, join, relative, sep } from 'node:path';
import ts from 'typescript';

const SCRIPT_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs']);
const STYLE_EXTENSIONS = new Set(['.css']);
// Folders holding the project's own code. Root-level files are read as well.
const SOURCE_DIRECTORIES = ['src', 'scripts', 'tests'];
const BUILTIN_MODULES = new Set(builtinModules);
// "./x", "/x", "@/x" (the alias of the project root), "virtual:x", "data:x", "node:x".
const NOT_A_PACKAGE = /^(\.|\/|@\/|[a-z][a-z0-9+.-]*:)/u;
const STYLE_IMPORT = /@(?:import|plugin|config)\s+(?:url\()?["']([^"']+)["']/gu;

function collectFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const entryPath = join(directory, entry.name);
    if (entry.isDirectory()) return collectFiles(entryPath);
    const extension = extname(entry.name);
    return SCRIPT_EXTENSIONS.has(extension) || STYLE_EXTENSIONS.has(extension) ? [entryPath] : [];
  });
}

function rootFiles(projectDirectory) {
  return readdirSync(projectDirectory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && SCRIPT_EXTENSIONS.has(extname(entry.name)))
    .map((entry) => join(projectDirectory, entry.name));
}

function specifiersOf(filePath) {
  const source = readFileSync(filePath, 'utf8');
  if (STYLE_EXTENSIONS.has(extname(filePath))) {
    return [...source.matchAll(STYLE_IMPORT)].map((match) => match[1]);
  }
  // TypeScript's own scanner: static and dynamic imports, re-exports,
  // require() and /// <reference types>.
  const scanned = ts.preProcessFile(source, true, true);
  return [...scanned.importedFiles, ...scanned.typeReferenceDirectives].map((reference) => reference.fileName);
}

/** "@scope/name/deep" gives "@scope/name"; "name/deep" gives "name". */
export function packageNameOf(specifier) {
  const parts = specifier.split('/');
  return specifier.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
}

export function findUndeclaredImports({ projectDirectory }) {
  const packageJson = JSON.parse(readFileSync(join(projectDirectory, 'package.json'), 'utf8'));
  const declared = new Set([
    ...Object.keys(packageJson.dependencies ?? {}),
    ...Object.keys(packageJson.devDependencies ?? {}),
  ]);
  const files = [
    ...rootFiles(projectDirectory),
    ...SOURCE_DIRECTORIES.flatMap((name) => collectFiles(join(projectDirectory, name))),
  ];
  const violations = [];
  for (const filePath of files) {
    const displayPath = relative(projectDirectory, filePath).split(sep).join('/');
    const names = new Set(
      specifiersOf(filePath)
        .filter((specifier) => !NOT_A_PACKAGE.test(specifier))
        .map(packageNameOf)
        .filter((name) => !BUILTIN_MODULES.has(name)),
    );
    for (const name of names) {
      if (!declared.has(name)) {
        violations.push(`${displayPath}: "${name}" is imported but is not in package.json.`);
      }
    }
  }
  return violations.sort();
}
