import { read } from "./files.js";

interface Rule { name: string; file: RegExp; content?: RegExp }
export interface Found { name: string; proof: string }

const BUILD = /(^|\/)(pom\.xml|build\.gradle(\.kts)?)$/;
const PACKAGE = /(^|\/)package\.json$/;
const RULES: Rule[] = [
  { name: "Java", file: /\.java$/ },
  { name: "Maven", file: /(^|\/)pom\.xml$/ },
  { name: "Gradle", file: /(^|\/)build\.gradle(\.kts)?$/ },
  { name: "Spring Boot", file: BUILD, content: /spring-boot/ },
  { name: "Kafka", file: BUILD, content: /kafka/ },
  { name: "Elasticsearch", file: BUILD, content: /elasticsearch/ },
  { name: "JPA", file: BUILD, content: /data-jpa|hibernate/ },
  { name: "PostgreSQL", file: BUILD, content: /postgresql/ },
  { name: "MySQL", file: BUILD, content: /mysql/ },
  { name: "Oracle", file: BUILD, content: /ojdbc/ },
  { name: "MongoDB", file: BUILD, content: /mongodb/ },
  { name: "Redis", file: BUILD, content: /redis/ },
  { name: "Feign", file: BUILD, content: /openfeign/ },
  { name: "Node.js", file: PACKAGE },
  { name: "React", file: PACKAGE, content: /"react"\s*:/ },
  { name: "Angular", file: PACKAGE, content: /"@angular\/core"\s*:/ },
  { name: "TypeScript", file: /(^|\/)tsconfig.*\.json$/ },
  { name: "Python", file: /\.py$/ },
  { name: "COBOL", file: /\.(cbl|cob|cpy)$/i },
  { name: "JCL", file: /\.jcl$/i },
  { name: "Swift", file: /\.swift$/ },
  { name: "JSP", file: /\.jsp$/i },
  { name: "Docker", file: /(^|\/)Dockerfile$/ },
  { name: "Jenkins", file: /(^|\/)Jenkinsfile$/ },
  { name: "GitHub Actions", file: /^\.github\/workflows\/.+\.ya?ml$/ },
];

export function detectStack(root: string, files: string[]): Found[] {
  const found: Found[] = [];
  for (const rule of RULES) {
    const proof = files.find((f) => rule.file.test(f) && (!rule.content || rule.content.test(read(root, f))));
    if (proof) found.push({ name: rule.name, proof });
  }
  return found;
}

export function stackAsMarkdown(stack: Found[]): string {
  const rows = stack.map((s) => `| ${s.name} | \`${s.proof}\` |`);
  return ["# Tech stack", "", "| Technology | Proof |", "|---|---|", ...rows, ""].join("\n");
}
