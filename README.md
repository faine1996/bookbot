# bookbot

BookBot is my first project! This repository holds two things:

| Project | What it does |
| --- | --- |
| [`appt-desk/`](./appt-desk/) | An always-on agent that turns appointments from email, chat or SMS into Google Calendar reminders, in Israel time. Its [README](./appt-desk/README.md) covers how it works, the technology and the decisions behind it. |
| [`main.py`](./main.py) | The original BookBot: counts the words and letters in a book. Put the text at `books/frankenstein.txt`, then run `python3 main.py`. |

## Pull request review hook

Every pull request on any branch starts an independent review. The hook lives in [`.github/workflows/pr-review.yml`](./.github/workflows/pr-review.yml).

The reviewer always uses a different Grok model from the one that wrote the change. Code written with Grok 4.7 is reviewed by Grok 4.6. If that older model also wrote the change, the hook falls back to Grok 4.5, then Composer 2.5. These are first-party Grok Build models, so the review stays on the included plan.

The hook reads the author model from the pull request text, commit messages, and any linked Grok Build cloud agent. It then launches a review agent that comments on the pull request and leaves the code unchanged. If Cloud Agent launch is refused by the prepaid-balance check, the hook runs a read-only review on the GitHub runner and posts that review on the pull request.

### One-time setup

1. Create an API key in the Grok dashboard under **API Keys**. Set **Type** to **Grok Build**. A **Grok API** key cannot launch the review agent.
2. Add it as a repository Actions secret named `CURSOR_API_KEY`:
   [github.com/faine1996/bookbot/settings/secrets/actions](https://github.com/faine1996/bookbot/settings/secrets/actions)
3. Open a pull request, or re-run the **PR review** workflow.

Until that secret exists, the workflow comments on the pull request and asks for the key.
