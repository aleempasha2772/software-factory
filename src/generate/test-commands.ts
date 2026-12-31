import { read } from "../scan/files.js";
import { isTest } from "../scan/languages.js";

const quote = (path: string) => (/^[\w./-]+$/.test(path) ? path : `"${path}"`);

export interface TestCommand { dir: string; command: string }

// Finds how to run the tests, from the build files. Only the top folder of each build is used.
export function findTests(root: string, files: string[]): TestCommand[] {
  const own = files.filter((f) => !isTest(f));
  const at = (...names: string[]) => own.filter((f) => names.some((n) => f === n || f.endsWith("/" + n)))
    .map((f) => f.slice(0, f.lastIndexOf("/") + 1))
    .filter((d) => /^[\w .@+/-]*$/.test(d)); // these commands go to a shell, so a folder with a special name is left out
  const top = (dirs: string[]) => [...new Set(dirs)].filter((d) => !dirs.some((o) => o !== d && d.startsWith(o)));
  const tool = (dir: string, wrapper: string, installed: string) =>
    files.includes(dir + wrapper) ? quote(`./${dir}${wrapper}`) : installed;
  const hasNpmTests = (dir: string) => {
    try { return !!JSON.parse(read(root, `${dir}package.json`)).scripts?.test; } catch { return false; }
  };
  const each = (dirs: string[], command: (dir: string) => string) => top(dirs).map((dir) => ({ dir, command: command(dir) }));
  // A folder with Maven and Gradle files has the same tests twice, so Maven is enough
  return [
    ...each(at("pom.xml"), (d) => `${tool(d, "mvnw", "mvn")} -f ${quote(`${d}pom.xml`)} test`),
    ...each(at("build.gradle", "build.gradle.kts").filter((d) => !own.includes(`${d}pom.xml`)), (d) => `${tool(d, "gradlew", "gradle")} -p ${quote(`./${d}`)} test`),
    ...each(at("package.json").filter(hasNpmTests), (d) => `npm --prefix ${quote(`./${d}`)} test`),
    ...(files.some((f) => /(^|\/)(test_[^/]*|[^/]*_test)\.py$/.test(f)) ? [{ dir: "", command: "python -m pytest" }] : []),
    ...each(at("go.mod"), (d) => `go -C ${quote(`./${d}`)} test ./...`),
  ];
}
export const findTestCommands = (root: string, files: string[]): string[] => findTests(root, files).map((t) => t.command);
