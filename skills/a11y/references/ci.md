# The gate in a CI system other than GitHub Actions

**For any CI but GitHub Actions, generate one shell script and call it from the CI file.** GitHub Actions keeps its own native workflow (`<a11y> ci`). Every other system runs the same script, so the logic (install, lint, browser, base branch, gate) lives in one place and the CI file only sets up Node, passes secrets and keeps the artifacts.

**If you don't:** each CI file grows its own copy of the steps, and they drift from the gate.

## Generate it

```sh
<a11y> ci --script --config a11y.config.json           # prints the script
<a11y> ci --script --config a11y.config.json --write  # saves a11y-gate.sh next to a11y.config.json, executable
```

`--write` refuses to replace an existing file unless `--force` (a kit bump is `--write --force`); `--out <file>` saves somewhere else. In a monorepo the script sits in the project folder and changes into its own directory first, so the CI can call it from the repository root (`./apps/web/a11y-gate.sh`) or from the folder. It is filled from the same values as the workflow: `kit.commit` (full sha, set once as `A11Y_COMMIT`), the package manager's lockfile, `stack.lint.command`, and the env names of the flows. A project with no flows gets a lint-only gate.

The script, in order: checks Node (exit 2 below the kit's minimum), checks that every secret the flows need is set (lists all missing names, exit 2, never prints values), installs the project, runs the lint command (exit 0 or 1 go on, 2 or more fails), installs the browser, works out the base branch, runs the gate and exits with its code. It does **not** set up Node, cache or upload artifacts: the CI file does. Keep `.a11y/` (the gate's raw output) and the lint report as artifacts, also when the job fails.

## The base branch

On a pull request the gate also lists the known failures added since the base branch. The script uses the first of these that is set and not empty:

1. `A11Y_BASE_REF` (set it yourself for any other CI),
2. `CHANGE_TARGET` (Jenkins multibranch pipelines),
3. `BITBUCKET_PR_DESTINATION_BRANCH` (Bitbucket Pipelines),
4. `CI_MERGE_REQUEST_TARGET_BRANCH_NAME` (GitLab CI).

The name must be a valid branch name (`git check-ref-format --branch`), otherwise the script exits 2. It then runs `git fetch --depth=1 origin` for that branch and passes `--base-ref origin/<branch>`. None set: no `--base-ref`, which is right for builds of the main branch.

## Secrets

Pull requests from forks get no secrets in most CI systems (GitLab runs a fork's merge request pipeline in the fork, not the parent project). A walk with a login then stops at the env check with exit 2. Skip the walk on those builds, or run it on a trusted one.

## Jenkins

Declarative `Jenkinsfile`, multibranch pipeline (the base branch variable exists only there). `-u root` is needed because the browser's system packages are installed with `--with-deps`; drop it if your agent already runs as root.

```groovy
pipeline {
  agent { docker { image 'node:24'; args '-u root' } }
  environment {
    A11Y_USER = credentials('a11y-user')           // secret text credentials, one per name in the flows' valueEnv
    A11Y_PASSWORD = credentials('a11y-password')
  }
  stages {
    stage('a11y') {
      steps { sh './a11y-gate.sh' }
    }
  }
  post {
    always { archiveArtifacts artifacts: '.a11y/**, a11y-lint-report.json', allowEmptyArchive: true }
  }
}
```

Use the lint report path the script header names. Verified against the Jenkins docs: the `docker` agent with `image`, `archiveArtifacts` with `allowEmptyArchive`, `credentials()` in `environment`, `post { always }`. Not verified there: `CHANGE_TARGET` (it is in the Pipeline Syntax global variable reference inside Jenkins, which the public site does not serve); `-u root` is common practice, not from those pages.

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
            - .a11y/**
            - a11y-lint-report.json
```

Put the secrets in repository variables, marked **Secured** (Repository settings, Repository variables). Pull request pipelines from forks do not get secured variables. Add a `branches: main:` pipeline with the same step if you want the gate on the main branch too.

Verified against Atlassian's docs: `image`, `pipelines: pull-requests:` with a `'**'` pattern, `artifacts` globs, `BITBUCKET_PR_DESTINATION_BRANCH` (set only for pull request pipelines). Not verified: that the dot folder `.a11y/` is matched by `.a11y/**` (check the step's Artifacts tab on the first run), and that artifacts are kept when the script fails (Atlassian documents a `capture-on` setting for the object form, default `always`; this list form is not stated).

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
      - a11y-lint-report.json
```

Put the secrets in CI/CD variables (Settings, CI/CD, Variables), marked **Masked**, and **Protected** if they should only reach protected branches (a merge request from an unprotected branch then gets none). Add `- if: $CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH` as a second rule to run on the default branch too.

Verified against GitLab's docs: `rules:if` with `merge_request_event`, `artifacts:when: always`, `artifacts:paths`, `CI_MERGE_REQUEST_TARGET_BRANCH_NAME`, forks (a merge request pipeline from a fork runs in the fork). Not verified: that `.a11y/` (a dot folder) is picked up by `paths` without `untracked`.

Sources: [Jenkins Pipeline syntax](https://www.jenkins.io/doc/book/pipeline/syntax/) · [Jenkins steps](https://www.jenkins.io/doc/pipeline/steps/core/) · [Bitbucket Pipelines](https://support.atlassian.com/bitbucket-cloud/docs/pipeline-start-conditions/) · [GitLab CI/CD YAML](https://docs.gitlab.com/ci/yaml/)

Last checked: 2026-12-18
