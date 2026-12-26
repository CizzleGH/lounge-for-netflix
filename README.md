# Lounge for Netflix

Get a console-like Netflix experience on your Windows PC. Use an Xbox-style controller to pick a profile, browse TV-style shelves, switch episodes and scrub through scenes with thumbnail previews. Keyboard and mouse controls are built in, too.

**[Download Lounge for Netflix · Windows x64 (.exe)](https://github.com/CizzleGH/lounge-for-netflix/releases/latest/download/Lounge-for-Netflix-Windows-x64.exe)** · [Release notes](https://github.com/CizzleGH/lounge-for-netflix/releases/latest)

Save the EXE in a writable folder and double-click it to start. Artwork and [automatic updates](#automatic-updates) are built in. You'll need an active Netflix membership to watch.

## Screenshots

### Browse Home

Move along a row with the D-pad. The selected poster opens into a wide preview with a short description.

![Netflix Home with JoJo’s Bizarre Adventure expanded into a landscape preview beside the portrait posters](docs/screenshots/home.jpg)

### Search with your controller

Press **Y** to open search. Choose letters on the left and browse matching titles on the right.

![The controller keyboard beside a grid of results including Steel Ball Run and Steel Rain](docs/screenshots/search.jpg)

### Pick an episode

Open **More Episodes** to switch seasons, read summaries and choose where to start.

![JoJo’s Bizarre Adventure with a season list, episode thumbnails and summaries](docs/screenshots/episodes.jpg)

## Start watching

You'll need Windows 10 or 11 x64, Microsoft Edge WebView2 Runtime and an internet connection.

1. [Download the Windows app](https://github.com/CizzleGH/lounge-for-netflix/releases/latest/download/Lounge-for-Netflix-Windows-x64.exe) and open **Lounge-for-Netflix-Windows-x64.exe**.
2. Sign in with your personal Netflix account and choose your profile. Lounge opens in fullscreen and remembers your preferred window mode.

### Automatic updates

**Coming from v0.1.1 or earlier?** Download the latest EXE once and use it in place of your old copy. Your sign-in and settings stay on this PC.

Starting with v0.1.2, Lounge checks this GitHub repository for a newer stable release in the background at launch. It checks the Windows EXE’s size and SHA-256 against GitHub’s release metadata before replacing your copy. Keep watching and the new version will open the next time you launch Lounge.

Keep the EXE in a writable folder on a local NTFS drive. Set `LOUNGE_DISABLE_UPDATES=1` before launching to disable update checks.

If a connection drops or GitHub is still preparing a release, leave Lounge open. It retries temporary failures twice in the background, normally after 4 and 15 seconds. GitHub may request a longer wait. If the update still fails, Lounge checks again the next time you launch it.

To troubleshoot an update, open `%LOCALAPPDATA%\LoungeForNetflix` in File Explorer. The last two checks are recorded locally in `update.log` and `update.previous.log`. An installed update takes effect when you reopen Lounge.

### Who handles sign-in?

**Netflix requires an active paid membership for playback.** Downloading Lounge does not give you free Netflix access or include a subscription. Your Netflix plan and account determine what you can watch.

Lounge opens Netflix’s own sign-in page over HTTPS in Microsoft Edge WebView2. Your credentials go directly to Netflix and never pass through a Lounge server. The signed-in session stays in a local WebView2 profile on your PC. On a shared PC, sign out through Netflix when you finish watching.

Lounge is an independent Windows app. Netflix manages your account, billing and playback.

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

Cargo downloads the locked dependencies on the first build. The executable includes the [artwork](dist/Artwork/) and model license. Lounge saves a copy of the license under `%LOCALAPPDATA%\LoungeForNetflix` on launch.

Source builds leave updates off by default. Add `-GitHubUpdates` to the build command to follow this repository’s releases. Publish a higher Cargo version as a stable `vMAJOR.MINOR.PATCH` release with the asset named `Lounge-for-Netflix-Windows-x64.exe`.

## Source guide

| Path | Responsibility |
| --- | --- |
| `src/main.rs`, `src/lounge.js` | Windows host, WebView, settings, controller polling and keyboard navigation |
| `src/television.js`, `src/tv.css` | Profiles, shelves, search, title details, episodes and motion |
| `src/player.js` | Playback controls, scrubbing, languages and episode prompts |
| `src/artwork.js`, `src/framing.rs` | Artwork selection, foreground detection and crop caching |
| `dist/Artwork/` | Curated covers, scene images, logos and edition matching files |

### Adding artwork

For custom covers, create an optional `Artwork` folder beside the EXE. A matching file overrides the built-in image. Remove the custom file and restart Lounge to use the original again.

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
