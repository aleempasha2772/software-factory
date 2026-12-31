import { DIR } from "../config/config.js";
import type { Checked } from "./instructions.js";
import { SECURITY_SKILL } from "./security.js";
import { front, MEMORY, quoted } from "./shared.js";

export function skillFiles(app: string, testCommands: string[], areas: Checked): Record<string, string> {
  const files: Record<string, string> = {};
  const skill = (name: string, when: string, text: string) => {
    files[`.github/skills/${app}-${name}/SKILL.md`] = front({ name: `${app}-${name}`, description: quoted(when) }) + `\n${text.trim()}\n`;
  };

  skill("intake", `Use at the start of a task in ${app}, to understand it and to find out if it is already done.`, `
1. Say the task in one sentence, in the words of the project. \`${DIR}/glossary.md\` explains the business words.
2. List what must be true when it is done. If something important is missing, ask at most 3 questions and stop.
3. Look in \`${MEMORY}/index.md\` for earlier tasks about the same thing. Open only those.
4. Search the code for it. Answer: done, partly done, not done or not sure. Show file and line as proof.
5. If it is done, stop.`);

  skill("architect", `Use to write the plan for a change in ${app}. Needs a task that is clear and not done yet.`, `
1. Find what the change may break, with the skill ${app}-change-impact.${areas.sections.length ? ` Use these too when the change touches them: ${areas.sections.map((a) => `${app}-${a.slug}-impact`).join(", ")}.` : ""}
2. Read "Past decisions" in \`${DIR}/team-notes.md\` and the fitting entries of the memory. Say so if the task goes against one.
3. Write the plan, short and exact:
   - Approach
   - Files to change, each with its full path and the reason
   - Tests to add or change
   - Risks
   - Security check: needed or not, and why. It is needed when the change touches login, permissions, APIs, outside input, personal data, secrets, encryption, settings or libraries
   - Out of scope`);

  skill("implement", `Use to carry out an approved plan in ${app}.`, `
1. Change only the files in the plan. If another file is needed, stop and ask first, even when the change looks small.
2. Follow the patterns of the code around your change.
3. Add or update unit tests. Never delete or weaken a test to make it pass.
4. Compare the files you changed with the plan. Undo anything extra.
5. Finish with this summary:
   - Work done, and what was not done
   - Files changed
   - The test command for the user to run, from the skill ${app}-build-and-test. Say that you have not run the tests
   - Open points`);

  skill("review", `Use to review a finished change in ${app}.`, `
1. You need the approved plan, the output of \`git status --short\` and the test result. Ask for what is missing.
2. Start your answer with a table of every file in that output: file | named in the plan? | what changed. Copy the file list from the plan word for word before you fill it in.
   A changed file that the plan does not name is a problem, even when the change looks sensible. So is a planned file that was not changed.
   Files in \`${MEMORY}/\` are the exception: they are always allowed.
3. Read the changed files yourself. Don't trust the summary. Check:
   - Does it do everything in the plan, and does it respect "Out of scope" and "Risks"?
   - Can it break what uses it? Use the skill ${app}-change-impact.
   - Would the tests fail if the change were wrong?
   - Is there a password, key or personal data in the change?
4. List the problems by importance, each with file and line. If there are none, say so.`);

  skill("qa-plan", `Use to plan the tests for a change in ${app}, or to find missing tests.`, `
1. Read the plan and the changed files. Find what else is affected, with the skill ${app}-change-impact.
2. Find the tests that exist for this code. Name them.
3. Write the test plan as a table: case | input | expected result | covered by which test, or "missing".
   Cover the normal case, the limits (one below, exactly at, one above), empty and wrong input, errors, and what worked before.
4. List the missing tests by importance.
5. Give the command to run the tests, from the skill ${app}-build-and-test.
6. List what a person must check by hand, as short steps.`);

  skill("change-impact", `Use when asked who uses a class, file or API in ${app}, or what a change may break.`, `
The map is hidden from Git, so use these exact paths. A search of the whole project skips them.

1. Look in \`${DIR}/map/items.jsonl\` for the name, and note its \`id\`.
2. Look in \`${DIR}/map/links.jsonl\` for that id. In \`to\`, it is being used. In \`from\`, it uses something.
3. If a class or file "offers" an API, look for the id of the API too. That finds other services that call it.
4. Open the files to confirm. A link with the status "guess" must be checked in the code.
5. Business words, rules and risky areas are in the same map, as items of the kind "word", "rule" and "area". Their links are "found in", "applies to" and "covers". Name every rule that applies to the code you found. Only the status "confirmed" was checked by a person.
6. Say what the map can't show: test files, objects used only inside a method, and everything in \`${DIR}/map/unclear.txt\` that matters here. Search the code for the name to find those.

If the code changed a lot since the map was made, ask the user to run \`evsf scan\`.`);

  skill("security-check", `Use when checking code in ${app} for security problems, or when a change touches login, permissions, APIs, outside input, personal data, secrets or libraries.`,
    SECURITY_SKILL.replaceAll("{app}", app));

  skill("build-and-test", `Use when building ${app} or running its tests.`, `
Run from the project's main folder:

${testCommands.length ? testCommands.map((c) => `- \`${c}\``).join("\n") : "- No test command was found. Ask the user, then write the command here."}

If one folder has both Maven and Gradle, one of them is enough.
Read the real output before saying that the tests passed.`);

  skill("lookback", `Use when a task in ${app} is done, when the user corrects you, or when something new was learned. Saves it to the memory.`, `
The memory helps the next person and the next agent. Save only what the code and the documents don't already say.

1. Read \`${MEMORY}/index.md\`. If an entry about the same thing exists, update it. Don't add a second one.
2. Write \`${MEMORY}/<short-name>.md\`, where the short name is the ticket number or 2 to 5 words with "-" between them. At most 25 lines:

   # <title>
   - Date: <today, or leave this line out if you don't know it>
   - Task: <one sentence>
   - Done: <what changed, and the main files>
   - Why: <the decision, and what was rejected>
   - Learned: <surprises, traps, corrections from the user>
   - Open: <what is left, or "nothing">

   For a single fact or a correction, the title and "Learned" are enough.
3. Add one line to the index, or update it: \`- [<title>](<short-name>.md): <when this helps, in under 15 words>\`
4. If an old entry is now wrong, correct or delete it, and say so.

Never save a password, key, token, or personal data. Never save a guess as a fact: write "not checked".
Only write in \`${MEMORY}/\`. Tell the user in one line what you saved.`);

  skill("release-notes", `Use to write release notes for ${app}, for a list of finished tasks or changes.`, `
1. Ask which tasks or commits belong to the release, if it is not clear.
2. Read their entries in \`${MEMORY}/\`, and check them against the changed code.
3. Write for the people who use the application, not for developers. Use the words from \`${DIR}/glossary.md\`:
   - New
   - Changed
   - Fixed
   - What you need to do (settings, database changes, new versions)
   - Known problems
4. Leave out empty parts and inside details. Never include a security problem that is not fixed yet.`);

  for (const area of areas.sections) {
    const checks = area.points.filter((p) => !/^Rule:/i.test(p.text));
    skill(`${area.slug}-impact`, `Use before changing ${area.title.toLowerCase()} in ${app}, to find everything that must change with it.`, `
> Made from \`${DIR}/change-areas.md\`, ${areas.confirmed ? "which a person has checked" : "which nobody has checked yet. Check each point in the code"}.

1. Say which part of "${area.title}" changes, and from what to what.
2. Check each of these:
${(checks.length ? checks : area.points).map((p) => `   - ${p.text.replace(/^Check:\s*/i, "")}${p.sources.length ? ` (${p.sources.map((s) => `\`${s}\``).join(", ")})` : ""}`).join("\n")}
3. Find other places with the skill ${app}-change-impact, and search the code for the names and values themselves.
4. Answer with a table: file | why it is affected | must change, check, or safe. Say what you could not find out.`);
  }
  return files;
}
