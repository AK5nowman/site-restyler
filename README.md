# Site Restyler

Edge extension that lets users apply their own CSS to chosen sites, with
auto-saving rules, live updates in open tabs, JSON import/export, and
admin-defined default rules. Works with Developer Mode off when
force-installed by policy.

## Layout

```
site-restyler-pack\
├── extension\            source (this is what gets packed)
│   ├── manifest.json
│   ├── background.js     injects CSS, live-updates open tabs
│   ├── common.js         pattern matching + config loading
│   ├── options.html/.css/.js   the settings page
│   ├── managed_schema.json     admin policy schema
│   └── defaults.json     admin rules bundled inside the CRX (optional)
├── pack.ps1              builds the CRX, update.xml and install .reg
├── keys\                 created by pack.ps1 (site-restyler.pem: back it up)
└── dist\                 created by pack.ps1
```

## Build and install

1. Run `powershell -ExecutionPolicy Bypass -File .\pack.ps1`
   (add `-InstallDir D:\Somewhere` if you don't want `C:\EdgeExt`).
2. Copy everything in `dist\` to `C:\EdgeExt\`. Restrict write access to admins
   only, since anything in that folder gets installed silently.
3. Import `C:\EdgeExt\install-policy.reg` (or set the same value through
   `gpedit.msc` -> Microsoft Edge -> Extensions -> "Control which extensions are installed silently").
4. Restart Edge. Check `edge://policy` and `edge://extensions`.
5. Click the extension icon (or Details -> Extension options) to open settings.
   If the icon is hidden, pin it from the puzzle-piece menu.

## Updating

Edit files in `extension\`, raise `"version"` in `manifest.json`, run `pack.ps1`
again (it reuses `keys\site-restyler.pem`, so the ID stays the same), and copy
`dist\` over `C:\EdgeExt\`. User rules are stored separately and survive updates.

## Admin defaults

Rules every user gets, shown read-only in the settings page. Two ways, and you can use both:

**A. Bundled.** Put rules in `extension\defaults.json` and repack:

```json
{
  "rules": [
    { "name": "Hide wiki banner", "pattern": "wiki.example.com", "css": ".site-banner { display: none !important; }" }
  ]
}
```

**B. Policy (change without repacking).** Replace `<ID>` with the extension ID that
`pack.ps1` prints:

```
Windows Registry Editor Version 5.00

[HKEY_LOCAL_MACHINE\SOFTWARE\Policies\Microsoft\Edge\3rdparty\Extensions\<ID>\policy]
"allowUserRules"=dword:00000001

[HKEY_LOCAL_MACHINE\SOFTWARE\Policies\Microsoft\Edge\3rdparty\Extensions\<ID>\policy\adminRules\1]
"name"="Hide wiki banner"
"pattern"="wiki.example.com"
"css"=".site-banner { display: none !important; }"

[HKEY_LOCAL_MACHINE\SOFTWARE\Policies\Microsoft\Edge\3rdparty\Extensions\<ID>\policy\adminRules\2]
"name"="Bigger text on the tracker"
"pattern"="tracker.example.com/*"
"css"="body { font-size: 18px !important; }"
```

Set `allowUserRules` to `0` to turn off personal rules and enforce admin rules only.
Policy changes apply to open tabs live. In `.reg` files, escape `"` as `\"` and `\` as `\\` inside CSS.

## Pattern syntax

| Pattern | Matches |
|---|---|
| `example.com` | any http(s) page on example.com and its subdomains |
| `*.example.com` | subdomains only |
| `example.com/docs/*` | only paths under /docs/ |
| `https://example.com/a*` | anything containing `://` is matched as a full-URL glob |

`*` matches any run of characters. Patterns are case-insensitive.

## Import / export format

```json
{ "app": "site-restyler", "version": 1,
  "rules": [ { "name": "...", "pattern": "example.com", "css": "...", "enabled": true } ] }
```
Import appends to existing rules. A bare array of rules also works.

## Notes

- Only `http` and `https` pages are styled. `edge://` pages and the Edge Add-ons store are off limits to extensions.
- CSS is injected like a page stylesheet. If a site's own rule wins, add `!important`.
- Rules are stored with `chrome.storage.local`, per Edge profile, on that machine.
- The extension has no network code and loads nothing remote.
