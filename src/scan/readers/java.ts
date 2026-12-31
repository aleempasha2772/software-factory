import { fileURLToPath } from "node:url";
import { Language, Parser, type Node } from "web-tree-sitter";
import { readJavaCalls, type WebCall } from "./java-calls.js";
import { all, kids, lineOf } from "./tree.js";

export interface Endpoint { verb: string; path: string; line: number }
export interface JavaType {
  name: string; fullName: string; kind: string; line: number;
  annotations: string[];
  uses: string[];                 // types it holds, extends or implements (simple names)
  imports: string[];
  endpoints: Endpoint[];          // offered by a controller
  feign?: { service: string; calls: Endpoint[] };
  calls: WebCall[];               // made with RestTemplate, WebClient or RestClient
  listens: string[]; publishes: string[];
  table?: string;
  unclear: string[];              // things the reader saw but could not work out
}

const KINDS: Record<string, string> = {
  class_declaration: "class", interface_declaration: "interface",
  record_declaration: "record", enum_declaration: "enum",
};
const VERBS: Record<string, string> = {
  GetMapping: "GET", PostMapping: "POST", PutMapping: "PUT",
  DeleteMapping: "DELETE", PatchMapping: "PATCH", RequestMapping: "ANY",
};

let parser: Parser | undefined;
let starting: Promise<void> | undefined;
// Loads the reader once, also when several scans start at the same time: two copies would damage each other's memory
export const startJavaReader = (): Promise<void> => (starting ??= load());
async function load(): Promise<void> {
  await Parser.init();
  const grammar = fileURLToPath(new URL("../../../grammars/tree-sitter-java.wasm", import.meta.url));
  parser = new Parser();
  parser.setLanguage(await Language.load(grammar));
}


function annotationsOf(n: Node): Node[] {
  const modifiers = kids(n).find((c) => c.type === "modifiers");
  return kids(modifiers).filter((c) => c.type === "annotation" || c.type === "marker_annotation");
}
const annotationName = (a: Node) => (a.childForFieldName("name")?.text ?? "").split(".").pop()!;

// Reads "x" from @A("x"), @A(value = "x") or @A({"x", "y"}). `unclear` means a constant was used.
function valuesOf(a: Node, keys: string[]): { values: string[]; unclear: boolean } {
  const args = kids(a.childForFieldName("arguments"));
  const picked = args.flatMap((arg) => {
    if (arg.type !== "element_value_pair") return keys.includes("value") ? [arg] : [];
    const value = arg.childForFieldName("value");
    return value && keys.includes(arg.childForFieldName("key")?.text ?? "") ? [value] : [];
  });
  const values = picked.flatMap((p) => (p.type === "string_literal" ? [p] : all(p, "string_literal")))
    .map((s) => s.text.slice(1, -1));
  return { values, unclear: picked.length > 0 && values.length === 0 };
}

export function joinPath(...parts: string[]): string {
  const path = parts.join("/").replace(/\{[^}]*\}/g, "{}").replace(/\/+/g, "/").replace(/\/$/, "");
  return path.startsWith("/") ? path : "/" + path;
}

export function readJava(source: string): JavaType[] {
  const tree = parser!.parse(source);
  if (!tree) return [];
  const root = tree.rootNode;
  const pkg = all(root, "package_declaration")[0]?.text.replace(/^package\s+|;|\s/g, "") ?? "";
  const imports = all(root, "import_declaration").map((i) => i.text.replace(/^import\s+(static\s+)?|;|\s/g, ""));
  const result: JavaType[] = [];

  const visit = (node: Node, outer: string) => {
    for (const child of kids(node)) {
      if (!KINDS[child.type]) { visit(child, outer); continue; }
      const name = child.childForFieldName("name")!.text;
      const type = describe(child, name, outer);
      result.push(type);
      visit(child.childForFieldName("body") ?? child, type.fullName);
    }
  };

  const describe = (node: Node, name: string, outer: string): JavaType => {
    const marks = annotationsOf(node);
    const names = marks.map(annotationName);
    const mark = (wanted: string) => marks.find((m) => annotationName(m) === wanted);
    const type: JavaType = {
      name, fullName: outer ? `${outer}.${name}` : name, kind: KINDS[node.type], line: lineOf(node),
      annotations: names, uses: [], imports, endpoints: [], calls: [], listens: [], publishes: [], unclear: [],
    };
    const body = node.childForFieldName("body");
    const members = kids(body).flatMap((m) => (m.type === "enum_body_declarations" ? kids(m) : [m]));

    // What it extends, implements, holds as a field, or receives in its constructor
    const typeSources = [
      ...kids(node).filter((c) => ["superclass", "super_interfaces", "extends_interfaces"].includes(c.type)),
      ...members.filter((m) => m.type === "field_declaration").map((m) => m.childForFieldName("type")),
      ...members.filter((m) => m.type === "constructor_declaration").map((m) => m.childForFieldName("parameters")),
      node.childForFieldName("parameters"),
    ];
    const used = typeSources.flatMap((s) => (s?.type === "type_identifier" ? [s] : all(s, "type_identifier")));
    type.uses = [...new Set(used.map((t) => t.text))].filter((t) => t !== name);

    // REST: offered by a controller, or called through a Feign client
    const feign = mark("FeignClient");
    const isController = names.includes("RestController") || names.includes("Controller");
    if (feign || isController) {
      const base = mark("RequestMapping") ? valuesOf(mark("RequestMapping")!, ["value", "path"]) : { values: [], unclear: false };
      const feignBase = feign ? valuesOf(feign, ["path"]).values : [];
      if (base.unclear) type.unclear.push(`line ${type.line}: base path of ${name} uses a constant`);
      const found: Endpoint[] = [];
      for (const method of members.filter((m) => m.type === "method_declaration")) {
        for (const a of annotationsOf(method).filter((x) => VERBS[annotationName(x)])) {
          const { values, unclear } = valuesOf(a, ["value", "path"]);
          if (unclear) { type.unclear.push(`line ${lineOf(a)}: path uses a constant`); continue; }
          const listed = [...a.text.matchAll(/RequestMethod\.(\w+)/g)].map((m) => m[1]);
          const verbs = listed.length ? listed : [VERBS[annotationName(a)]];
          for (const b of base.values.length ? base.values : [""]) {
            for (const v of values.length ? values : [""]) {
              for (const verb of verbs) found.push({ verb, path: joinPath(...feignBase, b, v), line: lineOf(a) });
            }
          }
        }
      }
      if (feign) type.feign = { service: valuesOf(feign, ["value", "name"]).values[0] ?? "", calls: found };
      else type.endpoints = found;
    }

    // Kafka
    for (const method of members.filter((m) => m.type === "method_declaration")) {
      for (const a of annotationsOf(method).filter((x) => annotationName(x) === "KafkaListener")) {
        const { values, unclear } = valuesOf(a, ["topics"]);
        type.listens.push(...values);
        if (unclear) type.unclear.push(`line ${lineOf(a)}: Kafka topic uses a constant`);
      }
    }
    for (const call of members.flatMap((m) => all(m, "method_invocation"))) {
      if (call.childForFieldName("name")?.text !== "send") continue;
      if (!/kafka/i.test(call.childForFieldName("object")?.text ?? "")) continue;
      const topic = kids(call.childForFieldName("arguments"))[0];
      if (topic?.type === "string_literal") type.publishes.push(topic.text.slice(1, -1));
      else type.unclear.push(`line ${lineOf(call)}: Kafka topic is not plain text`);
    }

    // Outgoing web calls. Any other web address in the code is reported, so nothing is hidden
    const own = members.filter((m) => !KINDS[m.type]);
    type.calls = readJavaCalls(own, imports);
    const hostOf = (url: string) => url.match(/^\w+:\/\/[^/]*/)?.[0];
    const followed = new Set(type.calls.map((c) => hostOf(c.url)));
    for (const text of own.flatMap((m) => all(m, "string_literal"))) {
      if (followed.has(hostOf(text.text.slice(1, -1)))) continue;
      if (/^"(https?|lb):\/\//.test(text.text)) type.unclear.push(`line ${lineOf(text)}: web address ${text.text} is not followed`);
    }

    if (mark("Table")) type.table = valuesOf(mark("Table")!, ["name"]).values[0];
    return type;
  };

  visit(root, pkg);
  tree.delete();
  return result;
}
