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
| Project settings (labels and components that can't ship as a known issue, the demo clock, whether the project is written to the Teamwork Graph) | To apply your project's choices |

On your Jira issues the app writes entity properties (`knownIssue`, `holdingUp`,
`knownIssueRef`) holding card state, so you can search with JQL. It adds a "relates to" link
and, when someone decides, a comment. These live in Jira like any other issue data.

### Teamwork Graph (optional, off by default)

The app can also write each known issue to your organization's Teamwork Graph, inside
Atlassian, so it can be found in Search and Rovo. Two steps are needed: an organization admin
connects the connector (Atlassian Administration → Connected apps), and a project admin turns
writing on for that project in the app's Setup tab. Until both happen, nothing is written.

**Everyone in your organization can find these documents**, including people who can't open the
project in Jira (for example people who only use Confluence). The connector can't limit a
document to the people who can see the Jira issue. So:

- Nothing is written for a project unless a project admin turns it on. Turning it off deletes
  that project's documents.
- A known issue is never written when its bug, or an issue it rests on, has an issue security
  level, or when the bug has a label or component from the project's ship policy (by default
  "security" and "data-loss"). If that changes after a document was written, the document is
  deleted on the next update.
- A document holds issue keys, version names, dates, states and the reasons in plain words. It
  never holds a summary, description, owner, customer note, account ID or the keys of incoming
  bugs (only how many there are).
- The document of a withdrawn or deleted known issue, or of a bug the app can no longer read, is
  deleted. A delete that fails is tried again on the next scheduled update.

Removing the connection removes all documents.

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
