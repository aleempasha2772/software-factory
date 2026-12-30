import type { Node } from "web-tree-sitter";
import { all, kids, lineOf } from "./tree.js";

// An outgoing web call. `url` starts with "?" when the first part comes from settings or a variable.
export interface WebCall { verb: string; url: string; line: number }

const CLIENT = /\.(RestTemplate|WebClient|RestClient)(\.|$)|^org\.springframework\.web\.client\.\*$/;
const TEMPLATE: Record<string, string> = {
  getForObject: "GET", getForEntity: "GET", postForObject: "POST", postForEntity: "POST",
  postForLocation: "POST", patchForObject: "PATCH", put: "PUT", delete: "DELETE", exchange: "",
};
const VERB = /^(get|post|put|delete|patch|head|options)$/;
const nameOf = (call: Node) => call.childForFieldName("name")?.text ?? "";
const argsOf = (call: Node) => kids(call.childForFieldName("arguments"));

// Finds calls made with Spring's RestTemplate, WebClient and RestClient.
export function readJavaCalls(members: Node[], imports: string[]): WebCall[] {
  if (!imports.some((i) => CLIENT.test(i))) return [];
  const declared = members.flatMap((m) => all(m, "variable_declarator"));

  // Works out the text of an address. Unknown pieces become {}, or "?" at the start.
  const textOf = (node: Node | null | undefined, depth = 0): string | undefined => {
    if (!node || depth > 5) return undefined;
    if (node.type === "string_literal") return node.text.slice(1, -1);
    if (node.type === "parenthesized_expression") return textOf(kids(node)[0], depth + 1);
    if (node.type === "identifier" || node.type === "field_access") {
      const name = node.text.replace(/^this\./, "");
      const values = declared.filter((d) => d.childForFieldName("name")?.text === name).map((d) => d.childForFieldName("value"));
      return values.length === 1 ? textOf(values[0], depth + 1) : undefined; // two meanings: don't guess
    }
    if (node.type === "binary_expression") {
      const left = textOf(node.childForFieldName("left"), depth + 1);
      const right = textOf(node.childForFieldName("right"), depth + 1);
      return left === undefined && right === undefined ? undefined : (left ?? "?") + (right ?? "{}");
    }
    if (node.type === "method_invocation" && /^(format|create)$/.test(nameOf(node))) {
      return textOf(argsOf(node)[0], depth + 1)?.replace(/%[sd]/g, "{}");
    }
    return undefined;
  };

  const invocations = members.flatMap((m) => all(m, "method_invocation"));
  const bases = [...new Set(invocations
    .filter((c) => nameOf(c) === "baseUrl" || nameOf(c) === "rootUri" || /^(WebClient|RestClient)\.create$/.test(`${c.childForFieldName("object")?.text}.${nameOf(c)}`))
    .map((c) => textOf(argsOf(c)[0])).filter((b): b is string => !!b))];

  const calls: WebCall[] = [];
  for (const call of invocations) {
    const name = nameOf(call);
    const first = argsOf(call)[0];
    let verb: string | undefined;
    let url: string | undefined;
    if (name === "uri" && first) {
      // client.get().uri("..."): the verb is earlier in the same chain
      for (let n = call.childForFieldName("object"); n?.type === "method_invocation" && !verb; n = n.childForFieldName("object")) {
        if (VERB.test(nameOf(n)) && !argsOf(n).length) verb = nameOf(n).toUpperCase();
        else if (nameOf(n) === "method") verb = argsOf(n)[0]?.text.split(".").pop();
      }
      if (!verb) continue;
      const path = first.type === "lambda_expression" ? all(first, "method_invocation").find((c) => nameOf(c) === "path") : undefined;
      url = path ? textOf(argsOf(path)[0]) : textOf(first);
    } else if (name in TEMPLATE && first && /rest|template/i.test(call.childForFieldName("object")?.text ?? "")) {
      verb = TEMPLATE[name] || (argsOf(call).map((a) => a.text.match(/HttpMethod\.(\w+)/)?.[1]).find(Boolean) ?? "ANY");
      url = textOf(first);
    } else continue;
    url ??= "?";
    if (url.startsWith("/") || url === "") url = (bases.length === 1 ? bases[0].replace(/\/$/, "") : "?") + url;
    calls.push({ verb, url, line: lineOf(call.childForFieldName("name")!) });
  }
  return calls;
}
