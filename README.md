# Git View

A bb page that shows a project's commit graph, branches, tags, stashes and worktrees, with everyday and advanced git actions.

## Cloning

**Clone…** has a Machine and a Provider dropdown with these entries: Clone with URL, GitHub.com, GitHub Enterprise Server, GitLab.com, GitLab (Self-Managed), Bitbucket.org, Bitbucket Data Center, Azure DevOps.

- **GitHub.com, GitLab.com, Bitbucket.org, Azure DevOps:** click **Connect to …**. Your browser opens, you sign in, and the repository list appears in a dropdown (with a filter box). This uses Git Credential Manager, which must be installed on the chosen machine (it comes with Git for Windows). The login is the machine's usual git login, so it is shared with your other git tools; the plugin stores nothing and the token never reaches the page. **Disconnect** removes that stored login for all tools. Azure DevOps asks for the organization name once.
- **GitHub Enterprise Server, GitLab (Self-Managed), Bitbucket Data Center:** click **Connect to …** after entering the server address and a token. Git Credential Manager can only sign in to these through an OAuth app registered by a server admin, so a token is used. The token is checked once and kept in the plugin's secret setting. Scopes: GitHub `repo`; GitLab `read_api` and `read_repository`; Bitbucket Data Center an HTTP access token with repository read permission.
- **Clone with URL:** paste any https, ssh or `git@host:path` address. No account is used: git uses its normal login and may open its own sign-in window for a private repository.
- Clones with an account never use the machine's credential helper prompts, so no extra sign-in window appears. "Add as a bb project" registers the clone so it shows up in Git View.
- A saved server (token) account is removed with **Remove** next to the Server dropdown in the Clone dialog.
- To add another provider: one file in `providers/` implementing `RepositoryProvider`, one line in `providers/index.ts`, its id in `ProviderId`, and an entry in `ui/providers.ts`.

## Compose commit messages with AI

In the Changes panel, **✨ Compose with AI** writes the commit message from your staged changes (or, with "Amend" ticked, from the whole last commit plus what is staged). Choose the provider and model with the picker next to the button; it is remembered. The message is only put in the box: edit it, or press **Undo** to get back what you had typed, then Commit yourself.

It starts one short, hidden agent thread in an empty temporary folder (never in your repository), gives it the staged diff (cut at 60,000 characters) and the last ten commit subjects, reads its reply and deletes the thread. It costs one short turn on the model you choose, and the staged diff is sent to that model's provider.

## Resolving conflicts with AI

When a merge, rebase, cherry-pick, revert or stash leaves conflicted files, the banner shows **Resolve with AI…**. Pick the provider and model with bb's model picker, add optional instructions, and an agent thread resolves and stages the files. It never commits or continues: review the diff, then press Continue.

## Development

- Test: `node --test test/*.test.mjs`
- Type check: `npx tsc --noEmit`
- Build: `bb plugin build`
- Reload after a change: `bb plugin reload git-view`
