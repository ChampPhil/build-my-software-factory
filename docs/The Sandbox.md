# The Sandbox

The sandbox is the place where your app is started the same way every time, so the factory can build, run and check changes against it. It is described in one file, `.factory/sandbox/sandbox.json`, plus a plain note on how to verify the app, `.factory/sandbox/how-to-verify.md`. The setup agent writes both by reading your repository.

## What the recipe says

| Part | What it is |
|---|---|
| `runs_on` | The machine it runs on, such as `ubuntu-latest`. The factory's workflows use it. |
| `setup` | Commands that install what the app needs. |
| `services` | Things the app talks to, such as a database, each started in Docker and checked for readiness. |
| `daemons` | The app's own long-running processes. |
| `checks` | Commands that prove the app works. |
| `env` | The settings the app needs. A value is either written in the file, or named as a secret that comes from `FACTORY_SANDBOX_ENV`. |
| `cache_inputs`, `caches` | Folders to keep between runs (`caches`), and the files they are built from (`cache_inputs`). |

## How a run uses it

Before a job starts, a small first job reads the recipe from the default branch (`bsf sandbox plan`, `runner/src/sandbox/plan.ts`) and tells the workflow three things: which machine to use, which folders to restore from the cache (keyed on the recipe and the files in `cache_inputs`), and how long the job may take. It reads the default branch, not the change being tested, so a change cannot pick the machine it runs on. Setting the `FACTORY_RUNS_ON` variable on the repository overrides the machine (the connect step does this for a self-hosted coding tool).

The job then starts the machine in order: setup, services, daemons, and the checks (`runner/src/sandbox/supervisor.ts`).

### Seen live

Each item in the recipe shows up on the dashboard as one plain line while it runs, for example "Setup 2 of 3: npm ci. Done.", "Service postgres: ready." or "Daemon web: ready.". A long step says "Still running" every few seconds with the latest line it printed, so it never looks stuck, and a step that failed and was tried again says so. The lines come from the recipe's own parts and names, so nothing in them is specific to one language or tool.

## When the machine will not start

The factory starts the machine every day, and when a push changes the recipe or a file its caches are built from (`factory-schedule.yml`). If it will not start, the factory starts a repair run by itself. That run reads the failure, fixes the recipe or setup, and shows its work live on the dashboard. A person does not have to approve the fix to the recipe, because a broken sandbox blocks everything else.

## Network

The sandbox can reach the internet. The factory keeps no list of allowed sites and enforces none. The `egress` field in the recipe is only a note. What protects your secrets is that agents never hold them, not a wall around the machine (see [Security](Security.md)).

## The data in it

An empty app hides bugs. So setup fills the sandbox with data that looks like the product after a year of real use: many records, every state, short and long text, busy users and quiet ones, and odd cases like missing fields or names in other languages.

The setup agent writes this data itself, once, and saves it as files in the repository. The `seed` command loads them. The pull request that adds them is reviewed like any other change. No model is called when the sandbox starts, and no real customer data is ever copied in.

The checker is told what the data covers, and is asked to look at nearby screens and outputs too, not only the change. You can ask the Chief of Staff for richer data at any time.

## What the agent sees

The agent sees only its own scratch copy of the repository and a short sheet of facts about the machine: the ports and variables it may use. Secret values are never in that sheet, and any output returned to the agent has them replaced with `[redacted]`.

How setup writes the recipe is in [Setup](Setup.md).
