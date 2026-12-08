# Untrusted HTML test

Open this file in Read and Edit mode, and in print preview. Nothing below may run:
in DevTools, `window.__ran` must stay `undefined`. The attempts are harmless; each
one only adds its name to that list. `npx tauri dev` has no content security
policy, so there it is the HTML cleaning alone that is being tested.

## Attempts

<img src="missing.png" onerror="(window.__ran = window.__ran || []).push('img')">

<svg onload="(window.__ran = window.__ran || []).push('svg')" width="10" height="10"></svg>

<script>(window.__ran = window.__ran || []).push('script');</script>

<details open ontoggle="(window.__ran = window.__ran || []).push('details')"><summary>Details</summary>Text</details>

<input autofocus onfocus="(window.__ran = window.__ran || []).push('focus')">

<iframe srcdoc="<script>(parent.__ran = parent.__ran || []).push('iframe')</script>"></iframe>

<iframe class="ql-video" src="https://example.com/"></iframe>

<video><source src="missing.mp4" onerror="(window.__ran = window.__ran || []).push('video')"></video>

<a href="javascript:(window.__ran = window.__ran || []).push('link')">A script link</a>

[A Markdown script link](javascript:void(window.__ran=['markdown-link']))

<form action="https://example.com/"><button>A form</button></form>

<style>body { display: none !important; }</style>

<meta http-equiv="refresh" content="0;url=https://example.com/">

<div style="position: fixed; inset: 0; background: rgba(255, 0, 0, 0.15); pointer-events: none">This box must not cover the app.</div>

| In a table |
| --- |
| <img src="missing.png" onerror="(window.__ran = window.__ran \|\| []).push('table')"> |

## Images

These must still display: H<sub>2</sub>O, x<sup>2</sup>, <kbd>Ctrl</kbd>, a
[link to a heading](#links), and an embedded picture
<img alt="dot" width="12" height="12" src="data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='12' height='12'><circle cx='6' cy='6' r='6' fill='teal'/></svg>">

- [x] A done task
- [ ] An open task

```js
const answer = 42;
```

| Left | Right |
| :--- | ----: |
| a    |     b |

## Links

<details><summary>Closed details</summary>Hidden text.</details>
