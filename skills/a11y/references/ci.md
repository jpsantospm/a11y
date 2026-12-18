# The gate in a CI system other than GitHub Actions

When `detect` reports top-level `ciFile`, use it to pick the matching example below (`Jenkinsfile` → Jenkins, `bitbucket-pipelines.yml` → Bitbucket, and so on).

**For any CI but GitHub Actions, generate one shell script and call it from the CI file.** GitHub Actions keeps its own native workflow (`<a11y> ci`). Every other system runs the same script, so the logic (install, lint, browser, base branch, gate) lives in one place and the CI file only sets up Node, passes secrets and keeps the artifacts.

**If you don't:** each CI file grows its own copy of the steps, and they drift from the gate.

## Generate it

```sh
<a11y> ci --script --config a11y.config.json           # prints the script
<a11y> ci --script --config a11y.config.json --write  # saves a11y-gate.sh next to a11y.config.json, executable
```

`--write` refuses to replace an existing file unless `--force` (a kit bump is `--write --force`); `--out <file>` saves somewhere else. In a monorepo the script sits in the project folder and changes into its own directory first, so the CI can call it from the repository root (`./apps/web/a11y-gate.sh`) or from the folder. It is filled from the same values as the workflow: `kit.commit` (full sha, set once as `A11Y_COMMIT`), the package manager's lockfile, `stack.lint.command`, and the env names of the flows. A project with no flows gets a lint-only gate.

The script, in order: checks that Node is on PATH and recent enough (exit 2 otherwise), checks that every secret the walked flows need is set (the `valueEnv` of the `main` flows and the setup flows they run `after`, plus `stack.app.secretEnv`; all missing names listed, exit 2, never prints values; no walk, no check), installs the project (pnpm and Yarn 2+ through `corepack`, which Node 25 and later no longer bundle: install it or use Node 24), runs the lint command (exit 0 or 1 go on, 2 or more fails), installs the browser, works out the base branch, runs the gate and exits with its code. It does **not** set up Node, cache or upload artifacts: the CI file does. Keep `.a11y/` (the gate's raw output) and the lint report as artifacts, also when the job fails.

## Use a Debian-based image, not Alpine

Run the script in a Debian-based image: `node:24`, `node:24-bookworm-slim`, or the Playwright image `mcr.microsoft.com/playwright`. Do not use `-alpine` (`node:24-alpine`): the walk's Chromium needs glibc and `install-browser --with-deps` uses apt. On Alpine a script with a walk prints that and exits 2; a lint-only script runs anywhere with Node.

## The base branch

On a pull request the gate also lists the known failures added since the base branch. The script uses the first of these that is set and not empty:

1. `A11Y_BASE_REF` (set it yourself for any other CI),
2. `CHANGE_TARGET` (Jenkins multibranch pipelines),
3. `BITBUCKET_PR_DESTINATION_BRANCH` (Bitbucket Pipelines),
4. `CI_MERGE_REQUEST_TARGET_BRANCH_NAME` (GitLab CI).

The name must be a valid branch name (`git check-ref-format --branch`), otherwise the script exits 2. It then runs `git fetch --depth=1 origin` for that branch and passes `--base-ref origin/<branch>`. None set: no `--base-ref`, which is right for builds of the main branch. If the fetch fails (a private remote with no credentials, no network), the script warns on stderr and runs the gate without `--base-ref`: the base ref only lists the known failures added since the base branch, so the verdict and the exit code do not change, but a reviewer loses that list. Give the fetch credentials (see Jenkins below) to get it back.

## Secrets

The names to provide are the `valueEnv` of the `main` flows and of the setup flows they run `after`, plus `stack.app.secretEnv` (the gate starts the app itself, so the app's secrets must be set too). Their values come from the CI's secret store, one credential or variable per name; the examples below show two. `stack.app.env` holds plain values and stays in the config, not in CI. A lint-only gate needs none.

Pull requests from forks get no secrets in most CI systems (GitLab runs a fork's merge request pipeline in the fork, not the parent project). A walk with a login then stops at the env check with exit 2. Skip the walk on those builds, or run it on a trusted one.

## Artifacts

Keep two things, also when the job fails: the gate's raw output folder `.a11y/`, and the lint report, at the path the script header names (it is the file `stack.lint.command` writes; the examples below write it as `<lint report>`, so replace that with the path). If the report is already under `.a11y/` (for example `.a11y/eslint-report.json`), the `.a11y/` entry covers it and you can drop the second line. In a monorepo, artifact paths are relative to the repository (or workspace) root, not to the project folder, so prefix both with it: `apps/web/.a11y/` and `apps/web/<lint report>`.

## Jenkins

Declarative `Jenkinsfile`, multibranch pipeline (the base branch variable exists only there). Two things come from running in a container: `-u root` is needed because `--with-deps` installs the browser's system packages (drop it if your agent already runs as root), and git then refuses a workspace owned by another user ("dubious ownership"), so the first step marks it safe. The base-branch fetch needs credentials when the remote is private: bind them around the script with `gitUsernamePassword` (an HTTPS credential; set `gitToolName` to a Git tool configured in Jenkins) or, for an SSH remote, wrap the step in `sshagent(credentials: ['<id>'])`.

```groovy
pipeline {
  agent { docker { image 'node:24'; args '-u root' } }
  environment {
    A11Y_USER = credentials('a11y-user')           // secret text credentials, one per name in the flows' valueEnv
    A11Y_PASSWORD = credentials('a11y-password')
  }
  stages {
    stage('a11y') {
      steps {
        sh 'git config --global --add safe.directory "$WORKSPACE"'
        withCredentials([gitUsernamePassword(credentialsId: 'a11y-git', gitToolName: 'git-tool')]) {
          sh './a11y-gate.sh'
        }
      }
    }
  }
  post {
    always {
      sh 'chown -R "$(stat -c %u:%g .)" .'   // still inside the container: hand the files back to the workspace owner
      archiveArtifacts artifacts: '.a11y/**, <lint report>', allowEmptyArchive: true
    }
  }
}
```

Scripted pipeline, the same steps (`node:24` is Debian-based; not `-alpine`):

```groovy
node {
  checkout scm
  try {
    withCredentials([string(credentialsId: 'a11y-user', variable: 'A11Y_USER'),         // secret text credentials, one per name in the flows' valueEnv
                     string(credentialsId: 'a11y-password', variable: 'A11Y_PASSWORD')]) {
      docker.image('node:24').inside('-u root') {
        sh 'git config --global --add safe.directory "$WORKSPACE"'
        try {
          withCredentials([gitUsernamePassword(credentialsId: 'a11y-git', gitToolName: 'git-tool')]) {
            sh './a11y-gate.sh'
          }
        } finally {
          sh 'chown -R "$(stat -c %u:%g .)" .'   // still inside the container: hand the files back to the workspace owner
        }
      }
    }
  } finally {
    archiveArtifacts artifacts: '.a11y/**, <lint report>', allowEmptyArchive: true
  }
}
```

The credentials work as in the declarative one: `withCredentials` binds the secrets (and `gitUsernamePassword`, or `sshagent` for an SSH remote, the base-branch fetch) around the `sh`.

The `chown` in both examples hands the files the root container wrote (`node_modules`, `.a11y/`, the lint report) back to the workspace owner: without it the next build's checkout or workspace cleanup fails on them.

Docs: [Pipeline syntax](https://www.jenkins.io/doc/book/pipeline/syntax/) (`docker` agent, `post`), [Jenkinsfile](https://www.jenkins.io/doc/book/pipeline/jenkinsfile/) (`credentials()`, `WORKSPACE`), [Git plugin](https://plugins.jenkins.io/git/) (`gitUsernamePassword`), [SSH Agent](https://www.jenkins.io/doc/pipeline/steps/ssh-agent/), [archiveArtifacts](https://www.jenkins.io/doc/pipeline/steps/core/). `CHANGE_TARGET` is in the Pipeline Syntax variable reference inside your Jenkins (`<your Jenkins>/pipeline-syntax/globals`); check it is set on your pull request builds. The `safe.directory` setting is git's own (see `git help config`).

## Bitbucket Pipelines

```yaml
image: node:24

pipelines:
  pull-requests:
    '**':
      - step:
          name: a11y
          script:
            - ./a11y-gate.sh
          artifacts:
            upload:
              - name: a11y
                type: scoped
                paths:
                  - .a11y/**
                  - <lint report>
                capture-on: always
```

`capture-on: always` uploads the artifacts when the step fails too, which is when you need them. Put the secrets in repository variables, marked **Secured** (Repository settings, Repository variables). Pull request pipelines from forks do not get secured variables. Add a `branches: main:` pipeline with the same step if you want the gate on the main branch too. After the first run, open the step's Artifacts tab to check that `.a11y/**` matched the dot folder; if it did not, list the files explicitly.

Docs: [Pipeline start conditions](https://support.atlassian.com/bitbucket-cloud/docs/pipeline-start-conditions/) (`pull-requests`), [Use artifacts in steps](https://support.atlassian.com/bitbucket-cloud/docs/use-artifacts-in-steps/) (`upload`, `capture-on`), [Variables and secrets](https://support.atlassian.com/bitbucket-cloud/docs/variables-and-secrets/) (`BITBUCKET_PR_DESTINATION_BRANCH`).

## GitLab CI

```yaml
a11y:
  image: node:24
  rules:
    - if: $CI_PIPELINE_SOURCE == "merge_request_event"
  script:
    - ./a11y-gate.sh
  artifacts:
    when: always
    paths:
      - .a11y/
      - <lint report>
```

Put the secrets in CI/CD variables (Settings, CI/CD, Variables), marked **Masked**, and **Protected** if they should only reach protected branches (a merge request from an unprotected branch then gets none). Add `- if: $CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH` as a second rule to run on the default branch too. If the first run uploads no `.a11y/` files, add `untracked: true` under `artifacts` (the folder is usually git-ignored).

Docs: [CI/CD YAML reference](https://docs.gitlab.com/ci/yaml/) (`rules:if`, `artifacts:when`, `artifacts:paths`), [Job artifacts](https://docs.gitlab.com/ci/jobs/job_artifacts/), [Merge request pipelines](https://docs.gitlab.com/ci/pipelines/merge_request_pipelines/) (forks), [Predefined variables](https://docs.gitlab.com/ci/variables/predefined_variables/) (`CI_MERGE_REQUEST_TARGET_BRANCH_NAME`).

Last checked: 2026-12-18
