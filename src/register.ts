import { registerHooks, type ModuleHooks } from "node:module";
import { createDefaultHooks } from "./create-hooks.ts";

const hooks: ModuleHooks = registerHooks(createDefaultHooks({ cwd: process.cwd() }));
export { hooks };
