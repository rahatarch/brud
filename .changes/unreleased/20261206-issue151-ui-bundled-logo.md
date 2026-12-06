---
group: core
component: ui
type: Fixed
bump: patch
issue: 151
pr: 0
breaking: false
---

Rendered the webview logo from the build output instead of a page attribute, so no image URL supplied by the host page can reach the DOM.

### Changelog

`packages/ui/src/App.tsx` no longer reads the `data-image-uri` attribute. The `<img>` element renders the bundled `icons/brud_icon_rounded_white.svg` through a module constant, which removes the last path by which DOM text reached a URL sink. A host that passed a custom logo through the attribute now sees the bundled icon, which is the same value the component already used when the attribute was absent.
