# Airworthy privacy policy

Last updated: 2026-11-15

Airworthy is a Forge app for Jira Cloud. It runs entirely on Atlassian's Forge platform
("Runs on Atlassian"): it has no servers of its own and sends no data outside Atlassian.

## What the app stores

In the app's Forge storage, inside your Atlassian site:

| Data | Why |
|---|---|
| Atlassian account IDs of the people who own a known issue or take a decision on it | To show the owner on the card and who decided what, and when |
| Issue keys, version names and the terms a known issue rests on | To work out each card's state |
| A short log of decisions and fix version moves (account ID, action, time) | To show what changed and who changed it |
| Project settings (labels and components that can't ship as a known issue, the demo clock) | To apply your project's choices |

On your Jira issues the app writes entity properties (`knownIssue`, `holdingUp`,
`knownIssueRef`) holding card state, so you can search with JQL. It adds a "relates to" link
and, when someone decides, a comment. These live in Jira like any other issue data.

Airworthy does not store names, email addresses, avatars, issue descriptions or comment text.
Display names are read from Jira when a card is shown and are not kept.

## What the app does not do

- No data leaves Atlassian: no external calls, analytics or tracking.
- No AI model or third-party service processes your data.
- Nothing is sold or shared.

## Access

The app reads and writes Jira on behalf of the person using it, so it can only show or change
what that person could see or change in Jira. Background updates (after an issue changes or a
version is released) run as the app and only touch issues that already have a known-issue card.

## Retention and deletion

Data stays in your site's Forge storage while the app is installed. After the app is
uninstalled, Atlassian handles the app's Forge storage for your site under the Forge platform's
own data retention terms. The entity properties,
links and comments written to Jira issues stay in Jira until you remove them; "Clean up
example" removes everything the example project created.

## Contact

Questions about this policy: open an issue at https://github.com/Elioz404/Airworthy/issues.
