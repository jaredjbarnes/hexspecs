import { Grammar, type Pattern } from "clarity-pattern-parser";

interface GrammarFile {
  resource: string;
  expression: string;
}
import common from "./grammars/common.cpat?raw";
import flow from "./grammars/flow.cpat?raw";
import root from "./grammars/hexspec.cpat?raw";
import machine from "./grammars/machine.cpat?raw";
import system from "./grammars/system.cpat?raw";

export const grammarSources: Record<string, string> = {
  "common.cpat": common,
  "system.cpat": system,
  "flow.cpat": flow,
  "machine.cpat": machine,
};

function resolveImportSync(resource: string): GrammarFile {
  const expression = grammarSources[resource];
  if (expression == null) throw new Error(`Unknown grammar import: ${resource}`);
  return { resource, expression };
}

export const patterns: Record<string, Pattern> = Grammar.parseString(root, { resolveImportSync });
export const specPattern: Pattern = patterns.spec;
