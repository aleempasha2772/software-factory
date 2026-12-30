import { read } from "../scan/files.js";
import { isTest } from "../scan/languages.js";

const quote = (path: string) => (/^[\w./-]+$/.test(path) ? path : `"${path}"`);

// Finds how to run the tests, from the build files. Only the top folder of each build is used.
export function findTestCommands(root: string, files: string[]): string[] {
  const own = files.filter((f) => !isTest(f));
  const at = (...names: string[]) => own.filter((f) => names.some((n) => f === n || f.endsWith("/" + n)))
    .map((f) => f.slice(0, f.lastIndexOf("/") + 1));
  const top = (dirs: string[]) => [...new Set(dirs)].filter((d) => !dirs.some((o) => o !== d && d.startsWith(o)));
  const tool = (dir: string, wrapper: string, installed: string) =>
    files.includes(dir + wrapper) ? quote(`./${dir}${wrapper}`) : installed;
  const hasNpmTests = (dir: string) => {
    try { return !!JSON.parse(read(root, `${dir}package.json`)).scripts?.test; } catch { return false; }
  };
  return [
    ...top(at("pom.xml")).map((d) => `${tool(d, "mvnw", "mvn")} -f ${quote(`${d}pom.xml`)} test`),
    ...top(at("build.gradle", "build.gradle.kts")).map((d) => `${tool(d, "gradlew", "gradle")} -p ${quote(`./${d}`)} test`),
    ...top(at("package.json").filter(hasNpmTests)).map((d) => `npm --prefix ${quote(`./${d}`)} test`),
    ...(files.some((f) => /(^|\/)(test_[^/]*|[^/]*_test)\.py$/.test(f)) ? ["python -m pytest"] : []),
    ...top(at("go.mod")).map((d) => `go -C ${quote(`./${d}`)} test ./...`),
  ];
}
