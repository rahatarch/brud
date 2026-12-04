---
group: core
component: daemon
type: Fixed
bump: patch
issue: 56
pr: 57
breaking: false
---

Accepted same-user client connections on local Unix sockets and Windows named pipes so user-owned bridges can connect without matching parent PIDs.
