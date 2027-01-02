# evsf: a software factory for existing code

**Safe Copilot changes in existing code.** evsf learns how your project works and which business rules it has. You approve every file that Copilot may change.

> Early version (0.1). Tried by hand on a Mac only. Windows and Linux are not tried with Copilot yet.

A real run on a small sample project. The plan is shortened here:

```
$ evsf run "An order can have at most 20 lines. createOrder must throw an error when there are more."

✓ plan         0:59   2 files to change

Files:
  - change src/orders.js: Enforce the maximum of 20 lines in `createOrder`.
  - change test/shop.js: Test acceptance at the limit and rejection above it.

evsf will run these tests on your computer: npm --prefix ./ test
Approve this plan? (y = yes, n = stop, or type what must change) y
✓ approve      0:00   you said yes
✓ first tests  0:00   passed
✓ implement    0:25   2 files changed
✓ check files  0:00   only planned files changed
✓ tests        0:00   passed
✓ review       0:27   nothing that must be fixed
✓ memory       0:08   saved

Done. Changed: src/orders.js, test/shop.js
The tests pass.
Nothing was committed.
```

## What it does

- **Reads your code without AI** and builds a map: classes, files, APIs, tables, and what uses what.
- **Lets Copilot write documents** about your project. They stay drafts until you check them, and unchecked rules are kept out of the instructions that Copilot loads by itself.
- **Creates agents, skills and instructions** for GitHub Copilot, named after your project.
- **Carries out a task step by step:** plan, your approval, change, file check, tests, review, memory.
- **Keeps a memory** of finished tasks and decisions for the next task.

## What you need

- Node.js 22.12 or newer (20.19 or newer also works)
- Git
- GitHub Copilot. Sign in once with the [Copilot CLI](https://docs.github.com/copilot/how-tos/copilot-cli): run `copilot`, then type `/login`. evsf uses the requests of your own Copilot plan

## Install

```
npm install -g @aleempasha/evsf
```

If this says `EACCES`, your global npm folder needs admin rights: use `sudo npm install -g @aleempasha/evsf`.

## Languages

| Language | What the map shows |
|---|---|
| Java | Classes and what they use, REST APIs, tables, Kafka topics, and calls between services |
| JavaScript, TypeScript, Python | Files and what they import, and web APIs in common frameworks. APIs are marked as a "guess" |
| Others, such as C#, Go, Kotlin, PHP, Ruby, COBOL and SQL | Files, and links between files where evsf recognises them |

evsf finds the test command for Maven, Gradle, npm, pytest and Go. For anything else you set it yourself, see below.

## Start

Run this inside your project:

```
evsf doctor           # is everything here?
evsf model            # choose a Copilot model
evsf setup            # documents, agents, skills and instructions
evsf confirm          # read the drafts and correct them
evsf setup ontology   # link business words and rules to the code
evsf confirm
evsf run "<a small change with a clear result>"
```

Commit or stash your own changes before `evsf run`, so that it can tell its changes from yours.

Read the drafts in `evsf confirm`. Copilot can write a rule that is the opposite of what your code does.

## How `evsf run` keeps your code safe

| Step | What happens |
|---|---|
| Plan | Copilot writes it. evsf refuses files outside the project and files that look like secrets |
| Approve | Nothing is edited before you say yes to exactly this plan |
| First tests | Your tests must pass before the change |
| Implement | Copilot has no shell and no web access, and can edit only the files in the plan |
| Check files | What Git reports must match the plan |
| Tests | Your tests must pass after the change |
| Review | A new Copilot session reviews the change. A serious problem stops the run |
| Memory | Copilot writes down what was done and decided, and evsf saves it |

Except for the review, code decides whether a step has passed, not Copilot. The review is Copilot's opinion, so look at the change yourself too.

evsf never commits. When a run stops, go on with `evsf run --continue`. You can type in your own words what should happen.

evsf runs your project's own test command on your computer. It shows the command before you approve. To set another one, add `"test": ["your command"]` to `.software-factory/config.json`.

## Commands

| Command | What it does | Uses Copilot requests |
|---|---|---|
| `evsf doctor` | Checks that everything needed is here | One small test, once a model is chosen |
| `evsf model` | Chooses the Copilot model | One small test |
| `evsf scan` | Builds the code map | No |
| `evsf apis` | Lists the REST APIs | No |
| `evsf who-uses <name>` | Shows what uses a class or file | No |
| `evsf about <name>` | Shows what the map knows about a word, rule, class, table or API | No |
| `evsf setup --dry-run` | Shows what `setup` would do | No |
| `evsf setup` | Creates everything | Yes |
| `evsf setup knowledge` | Only the documents | Yes |
| `evsf setup ontology` | Links business words and rules to the code | Yes, one call |
| `evsf setup skills`, `agents`, `instructions` | Only these files | No |
| `evsf confirm` | You check the drafts | No |
| `evsf run "<task>"` | Carries out a task | Yes, at least 4 steps |
| `evsf run --continue` | Goes on with the last run | Yes, for the steps that are left |
| `evsf eval` | Tests the agents on a small sample project | Yes |

## Use the agents without `evsf run`

`evsf setup` creates five agents: architect, implementer, reviewer, qa and security-reviewer. In the Copilot CLI, start one with its full name:

```
copilot --agent <project>-architect -p "<your task>"
```

`<project>` is the name in the files in `.github/agents`.

## Your data

- `setup` sends parts of your code to GitHub Copilot, and asks first. In a run, Copilot opens the files that it needs. evsf sends nothing to anyone else.
- `setup` doesn't send files that look like secrets, such as `.env` and key files, and removes passwords from the code where it recognises them.
- In a run, Copilot can't open or search files that look like secrets, such as `secrets.yml`. evsf recognises them by their name, so it can miss one. Copilot also reads the real source files, so it can see a password that is written into the code.
- Don't use evsf on code that you may not share with GitHub Copilot.

## Where the files are

| Folder | What is in it |
|---|---|
| `.software-factory/` | Documents, code map, memory, runs and settings |
| `.github/agents`, `skills`, `instructions` | What Copilot uses |

Git doesn't show these files. evsf hides them on your computer only, in `.git/info/exclude`, and never changes your `.gitignore`. So your team doesn't get them, and they have no backup in Git.

If you change a file, evsf keeps yours and puts its new version next to it as `.new`.

## Limits

- A run can't delete or move files.
- Without tests, nothing proves that a change works.
- Links in the code map can be missing. `.software-factory/map/unclear.txt` lists what evsf could not follow.
- Copilot doesn't answer the same way every time. Read the plan and the change.

## Remove evsf

In each project, first look at what would be deleted:

```
git clean -ndX .github
```

This lists every file in `.github` that Git ignores. When only evsf files are in the list, delete them:

```
git clean -fdX .github
rm -rf .software-factory
```

This also deletes your documents and the memory. Then remove the command: `npm uninstall -g @aleempasha/evsf`.

## Development

```
npm install
npm run build
npm test
npm link      # makes the evsf command use this folder
```

The Java grammar in `grammars/` comes from [tree-sitter-java](https://github.com/tree-sitter/tree-sitter-java) (MIT, see `grammars/tree-sitter-java.LICENSE`).

## Licence

[MIT](LICENSE)
