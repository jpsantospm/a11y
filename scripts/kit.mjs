// The kit's pin and how a command names the CLI. One place for both.

/** A full, lower-case git commit sha: the only form `kit.commit` accepts. */
export const FULL_SHA = /^[0-9a-f]{40}$/;

/** The public mirror: the kit's source when a project's `kit.source` is not set. */
export const KIT_REPO = 'github:jpsantospm/a11y';
/** `owner/repo` of the mirror. */
export const KIT_SLUG = KIT_REPO.replace(/^github:/, '');

/** The forms `kit.source` accepts (the ones npm can pin with `#<commit>`); the schema's pattern is the same. It keeps `-`, whitespace, `#` and shell characters out, because the value reaches `npx` and `git ls-remote`. */
export const KIT_SOURCE = new RegExp(String.raw`^(?!.*\.\.)(?:github:[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+|git\+ssh://(?!-)[A-Za-z0-9_.-]+@(?!-)[A-Za-z0-9.-]+(?::[0-9]+)?/[A-Za-z0-9_./-]+|git\+https://(?!-)[A-Za-z0-9.-]+(?::[0-9]+)?/[A-Za-z0-9_./-]+)$`);

/** The source of a loaded config: `kit.source`, else the mirror. */
export const kitSource = (config) => config?.kit?.source ?? KIT_REPO;

/** The CLI command: pinned (`npx -y <source>#<commit> a11y`), or without a commit the unpinned bootstrap. `source` is `kit.source`, default the mirror. */
export const kitCommand = (commit, source = KIT_REPO) => `npx -y ${source}${commit ? `#${commit}` : ''} a11y`;

/** Replaces the `<a11y>` placeholder in a config command with the pinned CLI command. */
export const expandKit = (command, commit, source = KIT_REPO) => (command ?? '').replaceAll('<a11y>', kitCommand(commit, source));
