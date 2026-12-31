import { DIR } from "../config/config.js";

// The general part follows the categories of the OWASP Top 10:2025 (https://owasp.org/Top10/), in our own words.
const CHECKS: [area: string, look: string][] = [
  ["A01 Access control", "Every API and page checks who may use it. A user can't reach another user's data by changing an id. An address from a user is never fetched by the server without a list of allowed places"],
  ["A02 Settings", "No debug mode, default password, open admin page or list of files. Cross-site rules (CORS) name real sites. Errors don't show internals"],
  ["A03 Libraries and build", "New libraries are needed, well known and pinned to a version. Build scripts don't run code from unknown places"],
  ["A04 Encryption", "Passwords are stored with a slow hash such as bcrypt or Argon2. No home-made or old encryption (MD5, SHA-1, DES). Private data travels over HTTPS. Random values for security come from a secure source"],
  ["A05 Injection", "Input never becomes part of SQL, a command, a file path, a template or HTML by joining text. It is passed as a parameter or escaped"],
  ["A06 Design", "Limits on tries, size and amount. Important steps are checked on the server, not only on the page"],
  ["A07 Login", "Sessions and tokens expire, are checked fully (signature, expiry, audience) and end at logout"],
  ["A08 Trusting data", "Data from outside is not turned into objects without checks (unsafe deserialization). Updates and webhooks are verified"],
  ["A09 Logs", "Failed logins and refused access are logged. Passwords, tokens and personal data are not"],
  ["A10 Errors", "When something fails, access is refused, not given. Errors are not swallowed"],
  ["Secrets", "No password, key or token in code, tests, settings files or logs"],
];

export const SECURITY_SKILL = `
Look only for real problems in code that you have read. Never change code while using this skill.

## 1. Know what to protect
Open only what you need, by the exact path (these files are hidden from Git, so a search skips them):
- \`${DIR}/security.md\`: how this project handles security today
- \`${DIR}/integrations.md\`: what comes in and goes out. These are the places an attacker can reach
- \`${DIR}/team-notes.md\`: the part "Our own security rules". These rules come on top of the list below

\`security.md\` describes what the code does, not what is right. When it is weaker than the list below, the list wins, and that is a finding.

## 2. Follow the input
For each changed or named file, find where outside input enters (request, file, message, setting) and follow it to where it is used. Use the skill {app}-change-impact to see who calls the code.

## 3. Check each area that applies
| Area | What must be true |
|---|---|
${CHECKS.map(([area, look]) => `| ${area} | ${look} |`).join("\n")}

## 4. Before you report a finding
- Read the code around it. Is the input already checked earlier, or by the framework?
- If you are not sure, say "needs a check" and what would settle it. Don't present a guess as a fact.
- Test data and examples are not findings, unless they hold a real secret.
- A password, key or token written in code outside the tests is always a finding, even when its name or value looks like a sample.
- Never repeat a secret in your answer. Show only the file and line, and say that it must be replaced, because it stays in the Git history.

## 5. Report
| How serious | Problem | File and line | What could happen | Fix |
|---|---|---|---|---|

- Critical: anyone can use it to reach data or take control. High: a normal user can. Medium: needs special conditions. Low: makes another attack easier.
- Then list the areas you checked and found fine, and the areas you could not check.
- Never say that the code "is secure". Say what you checked.
- End with: "This does not replace a code scanner or a library scanner."
`;
