// The kit's pin and how a command names the CLI. One place for both.

/** A full, lower-case git commit sha: the only form `kit.commit` accepts. */
export const FULL_SHA = /^[0-9a-f]{40}$/;

export const KIT_REPO = 'github:jpsantospm/a11y';
/** `owner/repo` of the kit. */
export const KIT_SLUG = KIT_REPO.replace(/^github:/, '');

/** The CLI command: pinned (`npx -y github:jpsantospm/a11y#<commit> a11y`), or without a commit the unpinned bootstrap (`npx -y github:jpsantospm/a11y a11y`). */
export const kitCommand = (commit) => `npx -y ${KIT_REPO}${commit ? `#${commit}` : ''} a11y`;

/** Replaces the `<a11y>` placeholder in a config command with the pinned CLI command. */
export const expandKit = (command, commit) => (command ?? '').replaceAll('<a11y>', kitCommand(commit));
