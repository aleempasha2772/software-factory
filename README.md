# evsf: a software factory for existing code

**Safe Copilot changes in existing code.** evsf learns how your project works and which business rules it has. You approve every file that Copilot may touch.

> Early version (0.1). Tried by hand on a Mac only. Windows and Linux are not tried with Copilot yet.

## What it does

- **Reads your code without AI** and builds a map: classes, files, APIs, tables, and what uses what.
- **Lets Copilot write documents** about your project. They stay drafts until you check them, and unchecked rules are kept out of the instructions that Copilot loads by itself.
- **Creates agents, skills and instructions** for GitHub Copilot, named after your project.
- **Carries out a task step by step:** plan, your approval, change, file check, tests, review, memory.
- **Keeps a memory** of finished tasks and decisions for the next task.

## What you need

- Node.js 22.12 or newer (20.19 or newer also works)
- Git
- GitHub Copilot, signed in on this computer. evsf uses the requests of your own Copilot plan

## Install

```
npm install -g evsf
```

## Start

Run this inside your project:

```
evsf doctor           # is everything here?
evsf model            # choose a Copilot model
evsf setup            # documents, agents, skills and instructions
evsf confirm          # read the drafts and correct them
evsf setup ontology   # link business words and rules to the code
evsf confirm
evsf run "A product name can have at most 100 characters. Add a test."
```

Read the drafts in `evsf confirm`. Copilot can write a rule that is the opposite of what your code does.

## How `evsf run` keeps your code safe

| Step | What is checked, by code and not by Copilot |
|---|---|
| Plan | No files outside the project, no files that look like secrets |
| Approve | Nothing is edited before you say yes to exactly this plan |
| First tests | Your tests must pass before the change |
| Implement | Copilot has no shell and no web access, and can edit only the files in the plan |
| Check files | What Git reports must match the plan |
| Tests | Your tests must pass after the change |
| Review | A new Copilot session reviews the change. A serious problem stops the run |
| Memory | What was done and decided is saved |

evsf never commits. When a run stops, go on with `evsf run --continue`.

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
| `evsf eval` | Tests the agents on a small sample project | Yes |

## Your data

- `setup` sends parts of your code to GitHub Copilot, and asks first. In a run, Copilot opens the files that it needs. evsf sends nothing to anyone else.
- Files that look like secrets, such as `.env` and key files, are not sent. Passwords in the code that `setup` sends are removed where evsf recognises them. In a run, Copilot reads the real source files, so a password written into the code can be read.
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

## Development

```
npm install
npm run build
npm test
npm link      # makes the evsf command use this folder
```

The Java grammar in `grammars/` comes from [tree-sitter-java](https://github.com/tree-sitter/tree-sitter-java) (MIT, see `grammars/tree-sitter-java.LICENSE`).
