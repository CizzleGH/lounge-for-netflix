# Lounge for Netflix

Browse and watch Netflix with an Xbox-style controller on a Windows PC. Lounge uses a Rust window and Microsoft Edge WebView2 to display Netflix with a TV-style layout, full-screen playback controls and keyboard and mouse support.

## Getting started

You need Windows, Microsoft Edge WebView2 Runtime, an internet connection and a Netflix membership for playback. On a fresh clone, [build the app](#build) first. Open **dist/Lounge for Netflix.exe**, sign in on Netflix’s own page and choose a profile. Lounge starts in fullscreen and remembers your preferred window mode.

## Browsing

- **Profiles and Home** — Choose a profile beside rotating featured artwork. Move up from the first shelf to the featured preview, then up again to Home, Shows, Movies and My Netflix. Pause on a tab to switch sections.
- **Shelves and search** — Move between portrait posters to expand the selected title into a landscape card with details and, when available, a muted preview. Search with the controller keyboard or type with a physical keyboard. Lounge loads more results as you browse.
- **Title details** — Resume an episode, browse seasons or parts in **More Episodes**, choose audio and subtitles, rate a title, manage My List or open credits. Available actions depend on the title. Leaving the primary play action selected for 12 seconds starts playback. Move away or switch windows to cancel.
- **Artwork** — Lounge preloads nearby images and uses Windows ML to locate the foreground subject when cropping landscape artwork. It can also use Netflix’s focal points, portrait covers and game artwork. Netflix supplies the catalog and can vary it by profile and region.

## Controls

| Action | Xbox-style controller | Keyboard or mouse |
| --- | --- | --- |
| Navigate | D-pad or left stick | Arrow keys or Tab |
| Select | A | Enter or click |
| Back or close a menu | B | Escape |
| Search | Y | / |
| Open the Lounge menu | View | F10 or click Lounge |
| Toggle fullscreen | Menu | F11 |
| Quit | View → Quit Lounge | Alt+F4 |

### During playback

- Press **A** to reveal hidden controls. Press **A** again on Play or Pause to toggle playback. **B** dismisses the visible controls. Press **B** again with the controls hidden to leave playback.
- Move **Up** to the top toolbar for Back, Play from Beginning and Next Episode. The selected action stays highlighted while you navigate. Next Episode is dimmed when Netflix supplies no next episode.
- From Play or Pause, tap **Left** or **Right** to scrub in ten-second steps. Hold to accelerate. The strip shows preview frames when available. Press **A** to seek or **B** to cancel.
- Choose a language shortcut, **Other…** for all available audio and subtitle tracks, or the gear for playback speed. Skip Intro, Skip Recap, Watch Credits and Next Episode appear when Netflix makes them available.

## Settings and account data

Open **View → Settings** or **F10 → Settings** to change hardware acceleration. It defaults to on. Quit and reopen Lounge to apply the change. Navigation animations follow the Windows reduced-motion preference.

Netflix manages sign-in and playback. Lounge stores the WebView profile and display preferences under `%LOCALAPPDATA%\LoungeForNetflix`. [Lounge for YouTube](https://github.com/CizzleGH/lounge-for-youtube) runs independently with its own profile.

If a title reports a protected-playback error, choose **Open in Microsoft Edge** in the Lounge menu. Lounge passes the current watch or title ID to Edge, or opens Browse from other screens. Edge uses its own sign-in session. [Netflix on Windows](https://help.netflix.com/en/node/23931)

## Build

Install Rust stable with the MSVC toolchain, Visual Studio C++ Build Tools and a Windows SDK. Run these commands from the repository root in PowerShell.

```powershell
.\Build.ps1
& ".\dist\Lounge for Netflix.exe"
```

Cargo downloads the locked dependencies on the first build. The script writes the executable and model license into `dist`. Keep the included [Artwork folder](dist/Artwork/) beside the executable when moving the app.

## Source guide

| Path | Responsibility |
| --- | --- |
| `src/main.rs`, `src/lounge.js` | Windows host, WebView, settings, controller polling and keyboard navigation |
| `src/television.js`, `src/tv.css` | Profiles, shelves, search, title details, episodes and motion |
| `src/player.js` | Playback controls, scrubbing, languages and episode prompts |
| `src/artwork.js`, `src/framing.rs` | Artwork selection, foreground detection and crop caching |
| `dist/Artwork/` | Curated covers, scene images, logos and edition matching files |

### Adding artwork

Use the numeric Netflix title ID as the filename prefix. Lounge can use a finished image or combine a scene with a separate logo. Match the landscape artwork to the poster when possible.

| Filename | Use |
| --- | --- |
| `<id>-poster.webp`, `<id>-search.webp` | Portrait artwork with title lettering for shelves and search |
| `<id>-wide.webp` | Finished landscape card with title lettering |
| `<id>-scene.webp`, `<id>-logo.webp` | Full-width background and transparent title logo |
| `<id>-boxshot.webp` | Fallback cover without release badges |
| `<id>-poster-plain.webp`, `<id>-search-plain.webp` | Alternate covers after a release announcement expires |

For time-sensitive artwork, a matching `.sources` file lists the Netflix image filenames for that edition, one per line. For example, `<id>-poster.sources` accompanies `<id>-poster.webp`.

## Credits

Lounge is an independent Windows client. Netflix provides the service, branding and title artwork. The bundled U²-Net foreground model by Xuebin Qin and colleagues uses the compact ONNX version published by rembg under Apache 2.0. [U²-Net](https://github.com/xuebinqin/U-2-Net) · [Model distribution](https://github.com/danielgatis/rembg/releases/tag/v0.0.0) · [Model license](src/framing/LICENSE-U2NET)
