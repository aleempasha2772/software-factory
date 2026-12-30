import { expect, test } from "vitest";
import { makeFinder, readAnyCode } from "../src/scan/readers/anycode.js";

// Reads one line of code from `path`, in a project that has these other files
function linksOf(path: string, code: string, others: string[]): string[] {
  const { references } = readAnyCode(path, code, makeFinder([path, ...others]));
  return references.map((r) => `${r.to} ${r.status}`);
}

test("COBOL: programs and copybooks are linked", () => {
  const code = "       COPY CUSTREC.\n           CALL 'PAYCALC' USING X.\n      *    CALL 'OLDPGM'.";
  expect(linksOf("cbl/MAIN.cbl", code, ["cpy/CUSTREC.cpy", "cbl/PAYCALC.cbl", "cbl/OLDPGM.cbl"]))
    .toEqual(["cpy/CUSTREC.cpy guess", "cbl/PAYCALC.cbl guess"]);
});
test("COBOL: a program call never points to a copybook or a job", () => {
  const call = "           CALL 'PAYCALC'.";
  expect(linksOf("cbl/MAIN.cbl", call, ["cpy/PAYCALC.cpy"])).toEqual([]);
  expect(linksOf("cbl/MAIN.cbl", call, ["cpy/PAYCALC.cpy", "jcl/PAYCALC.jcl", "src/PAYCALC.cbl"])).toEqual(["src/PAYCALC.cbl guess"]);
});
test("COBOL: a program name in a variable is reported", () => {
  const { unclear } = readAnyCode("MAIN.cbl", "           CALL WS-PGM.", makeFinder(["MAIN.cbl"]));
  expect(unclear).toEqual(["MAIN.cbl line 1: WS-PGM is a variable, so the program is not known"]);
});
test("JCL: the program that a job runs is linked", () => {
  expect(linksOf("jcl/DAILY.jcl", "//STEP1 EXEC PGM=PAYCALC", ["cbl/PAYCALC.cbl"])).toEqual(["cbl/PAYCALC.cbl guess"]);
});
test("TypeScript: files are linked, outside packages are not", () => {
  const code = "import { a } from './a.js';\nimport React from 'react';\nimport { b } from '@/lib/b';";
  expect(linksOf("src/main.ts", code, ["src/a.ts", "src/lib/b.ts", "src/react.ts"])).toEqual(["src/a.ts exact", "src/lib/b.ts guess"]);
});
test("Python: relative and package imports are linked", () => {
  const files = ["src/shop/__init__.py", "src/shop/orders.py"];
  expect(linksOf("src/shop/cli.py", "from .orders import find", files)).toEqual(["src/shop/orders.py exact"]);
  expect(linksOf("tests/test_orders.py", "from shop.orders import find", files)).toEqual(["src/shop/orders.py guess"]);
});
test("Python: a package import finds the package, not a deeper file with the same name", () => {
  const files = ["src/shop/__init__.py", "tests/apps/__init__.py", "tests/apps/shop.py"];
  expect(linksOf("tests/test_shop.py", "from shop import Shop", files)).toEqual(["src/shop/__init__.py guess"]);
});
