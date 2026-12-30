import * as fs from "node:fs";
import type { LoadHookSync, RegisterHooksOptions, ResolveHookSync } from "node:module";
import * as path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as ts from "typescript/sync";

export const defaultCompilerOptions: ts.CompilerOptions = {
  target: ts.ScriptTarget.ESNext,
  inlineSourceMap: true,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.NodeNext,
  jsx: ts.JsxEmit.ReactJSX,
};

export interface CreateDefaultHooksOptions {
  cwd: string;
  tsAPI?: ts.API;
}

export function createDefaultHooks({
  cwd,
  tsAPI = new ts.API({ cwd }),
}: CreateDefaultHooksOptions): RegisterHooksOptions {
  const tsconfigPath = findFileUpSync(cwd, "tsconfig.json");
  const compilerOptions = tsconfigPath ? tsAPI.parseConfigFile(tsconfigPath).options : defaultCompilerOptions;
  return createHooks({ cwd, compilerOptions, tsAPI });
}

export interface CreateHooksOptions {
  cwd: string;
  compilerOptions: ts.CompilerOptions;
  tsAPI?: ts.API;
}

export function createHooks({
  cwd,
  compilerOptions,
  tsAPI = new ts.API({ cwd }),
}: CreateHooksOptions): RegisterHooksOptions {
  const moduleResolver = tsAPI.createModuleResolver(compilerOptions);
  const executionCompilerOptions = adjustForExecution(compilerOptions);
  const isCommonJsOptions = executionCompilerOptions.module === ts.ModuleKind.CommonJS;
  const definitionExtensions = new Set<string>([".d.ts", ".d.cts", ".d.mts"]);
  const isTypescriptFile = (url: string) =>
    url.endsWith(".ts") || url.endsWith(".tsx") || url.endsWith(".mts") || url.endsWith(".cts");

  const resolve: ResolveHookSync = (specifier, context, nextResolve) => {
    const { parentURL } = context;
    if (parentURL !== undefined && isTypescriptFile(parentURL)) {
      const resolutionMode = context.conditions.includes("import")
        ? ts.ModuleKind.ESNext
        : context.conditions.includes("require")
          ? ts.ModuleKind.CommonJS
          : undefined;
      const { resolvedModule } = moduleResolver.resolveModuleName(
        specifier,
        path.dirname(fileURLToPath(parentURL)),
        resolutionMode,
      );

      if (resolvedModule && !definitionExtensions.has(resolvedModule.extension)) {
        return {
          url: pathToFileURL(resolvedModule.resolvedFileName).href,
          shortCircuit: true,
        };
      }
    }

    return nextResolve(specifier, context);
  };

  const load: LoadHookSync = (url, context, nextLoad) => {
    if (isTypescriptFile(url)) {
      const filePath = fileURLToPath(url);
      const source = fs.readFileSync(filePath, "utf8");
      return {
        source: tsAPI.transpileModule(source, {
          fileName: filePath,
          compilerOptions: executionCompilerOptions,
        }).outputText,
        format: isCommonJsOptions || filePath.endsWith(".cts") ? "commonjs" : "module",
        shortCircuit: true,
      };
    } else {
      return nextLoad(url, context);
    }
  };

  return {
    resolve,
    load,
  };
}

function adjustForExecution(originalOptions: ts.CompilerOptions): ts.CompilerOptions {
  const options = { ...originalOptions };
  if (options.module === undefined || isModuleKindNode(options.module)) {
    options.module = ts.ModuleKind.ESNext;
  }
  options.inlineSourceMap = true;
  options.sourceMap = options.inlineSources = undefined;
  options.mapRoot = options.sourceRoot = undefined;
  options.outDir = undefined;
  options.noEmit = undefined;
  options.rewriteRelativeImportExtensions = undefined;
  return options;
}

function isModuleKindNode(moduleKind: ts.ModuleKind): boolean {
  return moduleKind >= ts.ModuleKind.Node16 && moduleKind <= ts.ModuleKind.NodeNext;
}

function findFileUpSync(directoryPath: string, fileName: string): string | undefined {
  for (const directoryInChain of pathChainToRoot(directoryPath)) {
    const filePath = path.join(directoryInChain, fileName);
    try {
      if (fs.statSync(filePath, { throwIfNoEntry: false })?.isFile()) {
        return filePath;
      }
    } catch {}
  }
  return;
}

function* pathChainToRoot(currentPath: string) {
  let lastPath: string | undefined;
  while (lastPath !== currentPath) {
    yield currentPath;
    lastPath = currentPath;
    currentPath = path.dirname(currentPath);
  }
}
