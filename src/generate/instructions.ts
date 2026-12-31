import { DIR } from "../config/config.js";
import { globsOfArea, globsOfLanguage, type Section } from "./areas.js";
import { front, MEMORY } from "./shared.js";

export interface Checked { sections: Section[]; confirmed: boolean }
// Copilot follows an instruction without being asked, so rules from a draft stay out until a person has checked them.
const rules = (file: string, confirmed: boolean, text: string) => confirmed
  ? `> Made from \`${DIR}/${file}\`, which a person has checked.\n> To change it, edit that file and run \`evsf setup instructions\`.\n\n${text}`
  : `Nobody has checked the rules in \`${DIR}/${file}\` yet, so they are not shown here. Follow the code itself.\nAfter \`evsf confirm\`, the rules appear here.`;
const bullets = (section: Section, start?: RegExp) =>
  section.points.filter((p) => !start || start.test(p.text)).map((p) => `- ${start ? p.text.replace(start, "") : p.text}`).join("\n");

// Copilot adds an instruction by itself when it works on a file that fits "applyTo".
export function instructionFiles(app: string, standards: Checked, areas: Checked): Record<string, string> {
  const files: Record<string, string> = {};
  const add = (name: string, applyTo: string[], text: string) => {
    let path = `.github/instructions/${name}.instructions.md`;
    if (path in files) path = `.github/instructions/${name}-area.instructions.md`;
    files[path] = front({ applyTo: JSON.stringify(applyTo.join(",")) }) + `\n${text.trim()}\n`;
  };

  add(app, ["**"], `
# Working in ${app}

- What is known about this project is in \`${DIR}/\`. It is hidden from Git, so open files there by their exact path.
- Before a change, read \`${MEMORY}/index.md\` and open only the entries that fit.
- Make small changes, and follow the code around them.
- After a change, or when the user corrects you, save what is worth knowing with the skill ${app}-lookback.
- Never write a password, key, token or personal data into code, documents or the memory.`);

  for (const section of standards.sections) {
    const globs = globsOfLanguage(section);
    if (globs.length) add(section.slug, globs, `# ${section.title} in ${app}\n\n${rules("coding-standards.md", standards.confirmed, bullets(section))}`);
  }
  for (const area of areas.sections) {
    const globs = globsOfArea(area);
    if (!globs.length) continue;
    add(area.slug, globs, `# ${area.title} in ${app}\n\n${rules("change-areas.md", areas.confirmed, bullets(area, /^Rule:\s*/i) || bullets(area))}\n\nBefore you change this, use the skill ${app}-${area.slug}-impact.`);
  }
  return files;
}
