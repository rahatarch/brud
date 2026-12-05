---
group: core
component: sdk
type: Added
bump: patch
issue: 98
pr: 0
breaking: false
---

Automatically cast operation parameters to declared schema types (number, integer, boolean, object, array) when received by participants.

### Changelog

Added schema-driven parameter auto-casting in defineParticipant dispatch wrapper based on kind operation input.properties.
