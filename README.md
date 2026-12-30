# bookbot
BookBot is my first project!

The appointment agent lives in [`appt-desk/`](./appt-desk/).

## Pull request review hook

Every pull request on any branch starts an independent review. The hook lives in [`.github/workflows/pr-review.yml`](./.github/workflows/pr-review.yml).

The reviewer always uses a different model from the one that wrote the change. If the author model is Grok, the review runs on Claude Opus, GPT, or another family. If the author model is Claude, the review switches away from Claude. That split keeps the review from rubber-stamping the same model's habits.

The hook reads the author model from the pull request text, commit messages, and any linked Grok Build cloud agent. It then launches a review agent that comments on the pull request and leaves the code unchanged.

### One-time setup

1. Create an API key in the Grok Build dashboard under **API Keys**.
2. Add it as a repository Actions secret named `CURSOR_API_KEY`:
   [github.com/faine1996/bookbot/settings/secrets/actions](https://github.com/faine1996/bookbot/settings/secrets/actions)
3. Open a pull request, or re-run the **PR review** workflow.

Until that secret exists, the workflow comments on the pull request and asks for the key.
