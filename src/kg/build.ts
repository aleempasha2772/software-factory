import { posix } from "node:path";
import { read } from "../scan/files.js";
import { isTest, languageOf } from "../scan/languages.js";
import { makeFinder, readAnyCode } from "../scan/readers/anycode.js";
import { readJava, startJavaReader, type JavaType } from "../scan/readers/java.js";
import type { CodeMap, Item, Link } from "./types.js";

const BUILD_FILE = /(^|\/)(pom\.xml|build\.gradle(\.kts)?|package\.json|pyproject\.toml|requirements\.txt|go\.mod|Cargo\.toml|composer\.json|Gemfile)$|\.(cs|vb|fs)proj$/;
const sortBy = <T>(list: T[], key: (t: T) => string) => list.sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));

export async function buildMap(root: string, files: string[]): Promise<CodeMap> {
  await startJavaReader();
  const items = new Map<string, Item>();
  const links = new Map<string, Link>();
  const unclear: string[] = [];
  const addItem = (item: Item) => { if (!items.has(item.id)) items.set(item.id, item); };
  const addLink = (link: Link) => links.set(`${link.from}|${link.kind}|${link.to}`, link);

  // A module is the nearest folder with a build file
  const moduleDirs = files.filter((f) => BUILD_FILE.test(f))
    .map((f) => posix.dirname(f)).sort((a, b) => b.length - a.length);
  const dirOf = (path: string) => moduleDirs.find((d) => d === "." || path.startsWith(d + "/")) ?? ".";
  const moduleName = (dir: string) => (dir === "." ? "root" : dir);

  // Spring service names, so that @FeignClient("claim-service") finds the right module
  const serviceDir = new Map<string, string>();
  for (const f of files.filter((x) => /(^|\/)src\/main\/resources\/application\.(ya?ml|properties)$/.test(x))) {
    const text = read(root, f);
    const name = text.match(/^spring\.application\.name\s*[=:]\s*([\w.-]+)/m)?.[1]
      ?? text.match(/^\s*application:\s*\r?\n\s+name:\s*["']?([\w.-]+)/m)?.[1];
    if (name) serviceDir.set(name, dirOf(f));
  }

  const types: { type: JavaType; path: string; dir: string; id: string }[] = [];
  for (const path of files.filter((f) => f.endsWith(".java") && !isTest(f))) {
    const dir = dirOf(path);
    for (const type of readJava(read(root, path))) {
      const id = `${moduleName(dir)}:${type.fullName}`;
      types.push({ type, path, dir, id });
      addItem({ id, kind: type.kind, name: type.name, module: moduleName(dir), path, line: type.line });
      unclear.push(...type.unclear.map((u) => `${path} ${u}`));
    }
  }

  const endpoints: { id: string; dir: string; verb: string; path: string }[] = [];
  for (const { type, path, dir, id } of types) {
    for (const e of type.endpoints) {
      const eid = `${moduleName(dir)}:${e.verb} ${e.path}`;
      endpoints.push({ id: eid, dir, verb: e.verb, path: e.path });
      addItem({ id: eid, kind: "endpoint", name: `${e.verb} ${e.path}`, module: moduleName(dir), path, line: e.line });
      addLink({ from: id, to: eid, kind: "offers", path, line: e.line, status: "exact" });
    }
    const other = (kind: string, name: string, link: string) => {
      const oid = `${kind}:${name}`;
      addItem({ id: oid, kind, name, module: "", path, line: type.line });
      addLink({ from: id, to: oid, kind: link, path, line: type.line, status: "exact" });
    };
    for (const topic of type.listens) other("topic", topic, "listens to");
    for (const topic of type.publishes) other("topic", topic, "publishes to");
    if (type.table) other("table", type.table, "stored in");
  }

  for (const { type, path, dir, id } of types) {
    // Class to class: use the import first, then the same package
    const pkg = type.fullName.slice(0, type.fullName.lastIndexOf("."));
    for (const used of type.uses) {
      const wanted = type.imports.find((i) => i.endsWith("." + used)) ?? `${pkg}.${used}`;
      const wildcard = type.imports.filter((i) => i.endsWith(".*")).map((i) => i.slice(0, -1) + used);
      const matches = types.filter((t) => t.type.fullName === wanted || wildcard.includes(t.type.fullName)
        || t.type.fullName === `${type.fullName}.${used}`);
      const target = matches.find((t) => t.dir === dir) ?? matches[0];
      if (target) addLink({ from: id, to: target.id, kind: "uses", path, line: type.line, status: matches.length > 1 && target.dir !== dir ? "guess" : "exact" });
    }
    // Service to service: match a Feign call with a real endpoint
    for (const call of type.feign?.calls ?? []) {
      const matches = endpoints.filter((e) => e.dir !== dir && e.path === call.path && (e.verb === call.verb || e.verb === "ANY"));
      const named = matches.find((e) => e.dir === serviceDir.get(type.feign!.service));
      const target = named ?? (matches.length === 1 ? matches[0] : undefined);
      if (target) addLink({ from: id, to: target.id, kind: "calls", path, line: call.line, status: named ? "exact" : "guess" });
      else unclear.push(`${path} line ${call.line}: no endpoint found for ${call.verb} ${call.path} on "${type.feign!.service}"`);
    }
  }

  // Every other language: each file is an item, and imports, calls and includes become links
  const others = files.filter((f) => !f.endsWith(".java") && languageOf(f) && !isTest(f));
  const find = makeFinder(others);
  const fileId = (path: string) => `file:${path}`;
  for (const path of others) {
    const text = read(root, path);
    if (text.includes("\0")) continue; // not text
    addItem({ id: fileId(path), kind: `${languageOf(path)} file`, name: posix.basename(path), module: moduleName(dirOf(path)), path, line: 1 });
    const found = readAnyCode(path, text, find);
    unclear.push(...found.unclear);
    for (const r of found.references) addLink({ from: fileId(path), to: fileId(r.to), kind: "refers to", path, line: r.line, status: r.status });
  }

  return {
    items: sortBy([...items.values()], (i) => i.id),
    links: sortBy([...links.values()], (l) => `${l.from}|${l.kind}|${l.to}`),
    unclear: unclear.sort(),
  };
}
