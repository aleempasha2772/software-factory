import { expect, test } from "vitest";
import { asksForSecrets } from "../src/runtime/copilot.js";
import { isPrivate } from "../src/scan/files.js";

test.each([".env", ".env.local", "prod.env", ".npmrc", "web/.npmrc", ".yarnrc.yml", ".netrc", "_netrc", ".pypirc", ".pgpass", ".htpasswd",
  "infra/terraform.tfvars", "prod.auto.tfvars.json", "terraform.tfstate", "terraform.tfstate.backup", "kubeconfig", "prod.kubeconfig", "kubeconfig.yaml",
  "service-account.json", "service_account_prod.json", "serviceAccountKey.json", ".git/config", "lib/.git/config", ".aws/config", ".kube/config", ".ssh/config",
  "config/secrets.yml", "credentials.json", "server.key"])("%s is private", (path) => expect(isPrivate(path)).toBe(true));

test.each(["package.json", ".github/workflows/test.yml", ".gitignore", ".gitattributes", "src/environment.ts", "environment.yml", "src/env.js", "main.tf", "variables.tf",
  "k8s/service.yaml", "src/ServiceAccount.java", "src/SecretService.java", "application-prod.yml", ".software-factory/map/calls.txt"])("%s is not private", (path) => expect(isPrivate(path)).toBe(false));

test("a search aimed at these files is refused too", () => {
  for (const glob of ["**/.npmrc", "*.tfvars", "*.env", ".git/*"]) expect(asksForSecrets({ pattern: "x", glob })).toBe(true);
  for (const glob of ["*.json", "**/*.ts", ".github/**", "*"]) expect(asksForSecrets({ pattern: "x", glob })).toBe(false);
});
