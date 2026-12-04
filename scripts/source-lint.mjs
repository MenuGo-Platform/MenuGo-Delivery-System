#!/usr/bin/env node
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import ts from 'typescript';

const args = process.argv.slice(2);
const workspaceOnly = args.includes('--workspace');
const root = process.cwd();
const roots = workspaceOnly
  ? [root]
  : ['apps', 'services', 'packages', 'workers'].map((item) => path.join(root, item));
const sourceExtensions = new Set(['.ts', '.tsx']);
const ignoredDirectories = new Set(['node_modules', 'dist', 'build', '.expo', '.wrangler', 'coverage']);
const failures = [];
let sourceCount = 0;

async function collect(directory) {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error?.code === 'ENOENT') return [];
    throw error;
  }

  const files = [];
  for (const entry of entries) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (!ignoredDirectories.has(entry.name)) files.push(...await collect(fullPath));
    } else if (entry.isFile() && sourceExtensions.has(path.extname(entry.name))) {
      files.push(fullPath);
    }
  }
  return files;
}

function report(file, sourceFile, start, message, rule) {
  const location = sourceFile.getLineAndCharacterOfPosition(start);
  failures.push(`${path.relative(root, file)}:${location.line + 1}:${location.character + 1} ${rule} ${message}`);
}

for (const scanRoot of roots) {
  const files = await collect(scanRoot);
  for (const file of files) {
    const sourceText = await readFile(file, 'utf8');
    const sourceFile = ts.createSourceFile(
      file,
      sourceText,
      ts.ScriptTarget.Latest,
      true,
      path.extname(file) === '.tsx' ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    );
    sourceCount += 1;

    for (const diagnostic of sourceFile.parseDiagnostics) {
      report(file, sourceFile, diagnostic.start ?? 0, ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'), 'syntax');
    }

    const sourceLines = sourceText.split(/\r?\n/);
    for (let index = 0; index < sourceLines.length; index += 1) {
      if (/^\s*\/\/\s*@ts-nocheck\b/.test(sourceLines[index])) {
        const start = sourceFile.getPositionOfLineAndCharacter(index, 0);
        report(file, sourceFile, start, 'Remove @ts-nocheck; type checking must remain enabled.', 'no-ts-nocheck');
      }
    }

    const visit = (node) => {
      if (ts.isDebuggerStatement(node)) {
        report(file, sourceFile, node.getStart(sourceFile), 'Remove debugger statement.', 'no-debugger');
      }
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
        const name = node.expression.text;
        if (name === 'eval' || name === 'alert' || name === 'confirm' || name === 'prompt') {
          report(file, sourceFile, node.getStart(sourceFile), `Avoid direct ${name}() calls.`, 'unsafe-global-call');
        }
      }
      if (ts.isNewExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'Function') {
        report(file, sourceFile, node.getStart(sourceFile), 'Avoid dynamic Function construction.', 'no-dynamic-function');
      }
      ts.forEachChild(node, visit);
    };
    visit(sourceFile);
  }
}

if (failures.length) {
  console.error(`Source lint failed: ${failures.length} issue(s) across ${sourceCount} TypeScript file(s).`);
  for (const failure of failures) console.error(`- ${failure}`);
  process.exitCode = 1;
} else {
  console.log(`Source lint passed: ${sourceCount} TypeScript file(s) parsed; no debugger, eval, global alert/confirm/prompt, dynamic Function, or @ts-nocheck directives found.`);
}
