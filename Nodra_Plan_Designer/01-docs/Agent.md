# EITC Floor Planner work log

2026-12-15: New databases seed the initial administrator. Verified with isolated PostgreSQL tables: no session until password replacement, seven rejected, eight accepted, temporary password invalidated and new login successful. Verified live login form after restart.

2026-12-15: Applied the eight-character account password minimum in authentication and user management. Verified rejection at 7 and 257, acceptance at 8, 9 and 256, and the running setup form's eight-character prompt. Initial administrator provisioning pending resolution of the shorter supplied password.

## Project history

The Git history available on 2026-12-02 has two revisions. The entries below
describe their contents. The working tree also contains subsequent edits.

- `58c5d3f` introduced the static Persian floor planner, sample floor, SVG
  symbols and plan renderer, stylesheet, logo, Vazir font and hosting settings.
- `acbe3d7` added drawing tools, drag-and-drop placement, editable rack
  contents, a properties inspector and expanded canvas controls across the
  five frontend source files.
- The working copy at the start of this pass also included grouped office
  furniture, item sizing and transparency, wall openings, camera controls,
  drawing and wall-movement guides, a local preview server and Persian
  instructions. These were part of the baseline for this reorganization.

## 2026-12-02 · Project organization and rendering

Planned work: capture the current browser output and saved-plan behavior,
organize the frontend, assets, preview tooling and documentation, remove
overwritten definitions and repeated rendering work, and verify the resulting
app using the existing preview address.

### Changes made

- Grouped the CSS, three ordered scripts, logo and font under numbered
  directories in `dist/`. Updated the HTML and font URLs. The deployment root
  and browser entry point keep their established names.
- Moved the preview implementation to `02-tools/01-preview.cjs`. The original
  launch command loads it. It serves nested asset paths and the six former
  flat asset names. An optional `EITC_PREVIEW_PORT` allows side-by-side testing.
- Removed seven overwritten furniture/plant symbol definitions, an unused
  cursor symbol, an empty SVG definitions element, obsolete toolbar selectors
  and redundant mobile grid styling. Kept the active symbol geometry.
- In the library, reuse Persian number formatters by precision. In the plan
  renderer, build the fixed sample artwork once and calculate each wall's
  intersection constants once per camera coverage calculation.
- In the editor, pan the viewport without recreating the SVG scene during
  ordinary wheel and background-drag panning. Drawing and placement previews
  still redraw when the pointer's world coordinates change. Count item numbers
  in one pass and use a fixed preview ID during hover.
- Added the English manual, linked both guides from the Persian README, and
  updated the standing instructions in `AGENTS.md` to maintain this log.

### Verification

- Captured the initial SVG scene and a two-floor save from the previous
  working copy in an isolated Chrome profile. The updated editor produced
  identical initial scene markup and reopened that save with matching data.
- Exercised wall and room drawing, measurement, undo/redo, attached cameras
  and windows, rack contents, palette drag and drop, furniture rotation,
  transparency, theme persistence, floor switching, zoom, expanded view and
  the mobile canvas. Browser checks completed without page errors or failed
  resource requests on the new server.
- Also checked background drag panning, wheel panning during item placement
  and wall drafting, placement at the preview position, Escape cancellation,
  keyboard delete/undo and Ctrl + wheel zoom.
- For 20 ordinary wheel pans on the sample floor, full SVG scene replacements
  went from 20 to 0. Instrumented cosine calls in the same operations went
  from 3,300 to 0. These are operation counts for this test case.
- Checked JavaScript syntax, binary Git hashes for the logo and font, all 14
  manual inventory entries, GET and HEAD for the six new and six former local
  asset URLs, and the responses to a missing file and an unsupported method.
- The baseline ran on port 8786. The updated server passed its checks on
  port 8787. The existing process on 8786 still uses the previous flat-only
  request handler and requires a restart to serve this revision at that origin.

## Future changes

Before making a change, append a dated entry describing its scope and intended
checks. Complete that entry with the files changed, behavior affected, checks
actually run, their results and any outstanding work. Update the inventory in
the English manual when files or entry points change.

## 2026-12-02 · Project folder rename

Planned: rename the project directory to Plan Designer and verify the entry points.
Completed the rename. Verified entry points, Git metadata and manual. Restarted both local previews and confirmed that both serve the editor script.

## Portable launch and artwork

Planned: bundle offline servers, add Windows and Linux launchers, extract SVG artwork, and verify local serving.

Completed: bundled verified official Node.js v24.23.0 distributions for Windows x64 and Linux x64/ARM64 with their license. Added relative-path launchers, browser opening and same-copy detection. Extracted 49 individual SVG assets into dist/03-images and connected the editor to them. Updated both guides and recorded Linux launch permissions and LF checkout settings.

Verified the Windows batch launcher from another directory, fresh HTTP startup and repeated launch. Browser regression checks passed for the original scene, saved plans, tools, placement, panning and mobile layout. Parsed all SVGs as XML and checked the Linux ELF architectures. Native Linux execution was unavailable on this Windows host.

## 2026-12-02 · Coverage controls and column occlusion

Planned: clip camera sight at columns, display the selected camera's coverage, add an adjustable metric radius for access points, and verify selection, geometry, undo and persistence in the local browser.

## 2026-12-02 · File organization

Planned: group documentation, launchers and server entry point and verify references.
Completed: moved all Markdown files into 01-docs, both desktop launchers into 03-launchers and serve.cjs into 02-tools. Updated paths, checked documentation links and ran the relocated Windows launcher.

Completed: only the clicked camera shows coverage. Column edges participate in camera sight calculations at the rendered position and scale. The selected access point shows a dashed green radius with synchronized meter input and slider.

Verified at 127.0.0.1:8786 in Chromium: camera-only selection, rotating a selected halo, column occlusion before and after scaling, access-point defaults, live control synchronization, invalid input handling, undo and persistence after reload. JavaScript syntax checks passed.

## 2026-12-02 · Manual save and English tooltips

Planned: add a floppy-disk Save action next to Undo, localize hover labels to concise English, and verify persistence and tooltips in Chromium.

Completed: the floppy-disk Save control writes both floors to browser storage. Buttons, palette tiles and plan items show concise English hover labels. Verified the icon, exact Undo/Redo labels, fullscreen tooltip, manual save and reload in Chromium without page errors.

## 2026-12-02 · Plan management and drawing tools

Planned: pass camera sight through window spans, remove the library hint, add named plans, circular arcs and circles, partial erasing and editable labels. Verify drawing, undo and saved-plan compatibility in Chromium.

Completed: named plan management, camera sight through window spans, circular drawing tools, editable text, whole and metric partial erasing, and removal of the library hint. Updated the manual inventory descriptions and controls.

Verified on port 8786 in Chromium: add/rename/open plans and reload, curve and circle drawing, text and escaped markup, window sight, whole and partial erasing, undo, camera and AP controls, and manual saving. JavaScript syntax checks passed.

## 2026-12-02 · Plan selector and drawing actions

Planned: restore direct plan selection, add line measurement and deletion actions, and update the eraser dropdown, cursor and size control. Verify these interactions in Chromium.

Completed: restored the plan dropdown with management last, added click menus for measuring and deleting straight and curved geometry, and updated the eraser dropdown, dashed cursor and size slider. Updated the manual.

Verified in Chromium: direct plan switching, plan dialog and persistence, measurement of a straight wall, arc and circle, deletion and undo, both eraser cursors, and the partial eraser range control. The drawing and window regressions also passed.

## 2026-12-02 · Drawing icons and magnetic doors

Planned: update tool labels and artwork, improve library contrast, fit doors to wall gaps, and verify rotation, mirroring and persistence.

Completed: put Hand first, renamed Straight Line, introduced four purpose-built icons, increased library contrast, and added magnetic door sizing, 180-degree rotation and mirroring. Updated the manual inventory.

Verified in Chromium on port 8786: tool order and icon geometry, magnetic preview and drop into a two-meter wall gap, opening width, rotation, mirroring, and reload. JavaScript syntax checks passed.

## 2026-12-02 · Curved hosting and enclosed rooms

Planned: regroup architectural tools, adjust the door and plan controls, mount cameras and windows on curves, and shade enclosed rooms. Verify locally in Chromium.

Completed: moved plan management to the icon by the dropdown, grouped the door actions, moved architectural components to Design, added curved window and camera mounting, and shaded bounded rooms including fitted doors across openings. Curved attachments follow the host and are reassigned to surviving portions when cut.

Verified on port 8786 in Chromium: plan dialog, palette contents, door controls, mixed straight/curved room closure, sight through a curved window, camera mounting and movement, partial erase, undo, reload and manual saving.

## 2026-12-02 · Dimension lines and door shortcuts

Planned: verify primary-click line menus, match ruler visuals to the sample plan, add door keyboard shortcuts, and test the local editor.

Completed: the primary-click line menu opens after pointer release, the ruler draws offset dimension and extension lines, and R and Alt+R use the selected door's mirror and rotate actions.

Verified in Chromium: left and right clicks, drag suppression, live and final ruler graphics, both door shortcuts, input focus protection and undo. The curved-room workflow also passed.

## 2026-12-02 · Door shortcut tooltips

Planned: display the existing mirror and rotate shortcuts in the two door button tooltips. Verify the tooltips and shortcuts in Chromium.

Completed and verified in Chromium: hovering over the door buttons exposes “Mirror (R)” and “Rotate 180° (Alt + R)”. Both shortcuts and undo passed the browser check.

## Internal network preview
Added optional EITC_PREVIEW_HOST for binding to a chosen LAN IP. Default remains loopback. Automatic launch of the LAN listener was blocked by the environment.

## Drawing toolbar
Plan: move all design tools above the map and keep the equipment library visible.
Completed: moved 12 design controls and the eraser menu into the canvas header. Tested toolbar selection, eraser options, architecture placement selection, equipment selection and mobile access in Chrome.

## Toolbar labels and network equipment
Plan: show English tooltips above the plan and add three placeable network symbols.
Completed: added the printer, client PC and rack-mount server SVGs and catalog entries. Verified all 12 icon-only buttons have English titles and placed all three devices in an isolated Chrome session.

## 2026-12-05 · Compact tools, camera details and plan drafts

Planned: keep drawing buttons square at fixed dimensions, add structured per-camera technical details, and simplify the plans dialog to explicit per-row saves. Verify locally in Chromium.

Completed: fixed square toolbar buttons, a per-camera Technical Details tab, one green Save Plan action per row, a draft-only Add Plan button, and theme-aware red close hover. Updated the manual.

Verified in Chromium on port 8786: 32 px toolbar buttons across view sizes and fullscreen, unsaved plan draft discard, explicit add/rename saves, close hover, both camera models, per-camera technical data after reload, and keyboard tab navigation.

## 2026-12-05 · Generated camera 3D view

Planned: research Iranian ceiling-height requirements, set editable mounting defaults, and generate an on-demand 3D camera view from the saved plan. Verify geometry, controls and resource lifecycle in the local browser.

Completed: added the on-demand WebGL camera view, generated geometry from current plan walls and curves, window openings and columns, and editable mounting defaults. Ceiling is 2.8 m as a modeling assumption; dome offset is 0 and bullet offset is 0.3 m. Reviewed Part 4 ceiling minima and an engineering clear-height example. Updated inventory and user guidance.

Verified in Chromium: no 3D module load before opening, successful WebGL rendering, bullet and dome height defaults, ceiling save/reload, reopening, closing and mobile sizing. Visually inspected the generated camera scene. The preview uses simplified furnishing volumes and assumed window vertical extents.

## 2026-12-05 · Smoother 3D styling

Planned: use the active editor palette in 3D, soften volume edges and lighting, and visually verify both themes without changing saved plan geometry.

Completed: the 3D renderer reads colors from the active editor theme, uses subtle directional shading and theme-colored distance blending, and rounds the corners and top edges of volumes. Walls now have thin rounded thickness.

Verified JavaScript syntax and browser rendering in dark and light themes, saved camera settings, closing/reopening and mobile sizing. Visually inspected screenshots in both themes. Furniture remains simplified geometry.

## 2026-12-05 · Mouse camera control, door headers and Nodra logo

Planned: add pointer dragging to the 3D camera view, fill walls above door openings, locate the supplied Nodra artwork and update the header. Verify rendering and interactions locally.

Completed: added drag-to-look in the 3D canvas with synchronized yaw and tilt sliders. Added header walls above fitted and sample door openings. Replaced the header image with the Nodra logo extracted from D:/Nodra/Nodra VMS/Nodra-VMS-Map-Demo.html.

Verified in Chromium: pointer drag, slider synchronization, saved view, closing cleanup, header geometry above a fitted door and successful Nodra image loading. Visually inspected the updated view. Updated the manual and asset inventory.

## 2026-12-05 · Reverse horizontal mouse look

Planned: reverse only the horizontal drag direction in the 3D camera view and verify both directions in the browser.

Completed: horizontal drag now increases yaw when dragging right and decreases yaw when dragging left. Verified both directions in Chromium and checked that a horizontal drag keeps the tilt fixed.

## 2026-12-05 · Component menus and wall rotation

Planned: extend primary-click actions to components and add a right-click rotate action with endpoint handles for straight walls. Verify attached objects, undo and persistence.

Completed: component left clicks open Measure/Delete actions. Straight-wall right clicks add Rotate, with two endpoint handles that preserve length and rotate around the opposite endpoint. Mounted camera positions and direction and wall windows follow the rotation.

Verified in Chromium: component menu, dimension display, delete/undo, wall context rotation, two handles, preserved wall length, attached window geometry, undo/redo and reload. JavaScript syntax checks passed.

## 2026-12-05 · Left-click selection

Planned: remove the automatic action menu on left clicks and verify selection and the right-click wall menu in Chromium.

Completed: removed the automatic left-click action popup. Verified selection of rack, camera, access point and wall without a popup and the straight-wall right-click Rotate action in Chromium. Updated the manual.

## 2026-12-05 · Camera clearance, save toast and English UI

Planned: keep the 3D lens outside nearby wall surfaces, show a small manual-save notification, and add persistent English UI with LTR controls while preserving plan geometry and user content. Verify in Chromium.

Completed: fixed the lens origin independently of view yaw, added 16 cm clearance from wall centre lines and corner resolution, retained mounting side across saving/reopening, and kept the lens below the ceiling surface. Manual Save now shows a three-second accessible success/error toast. Added a persistent header language toggle, English translations for static and dynamic interface controls, LTR styling and Latin interface typography. SVG plan artwork, annotations, custom plan names and input values are excluded from translation. Added the localization source to the numbered inventory.

Verified in headless Chromium with software WebGL: wall and corner clearance, fixed eye uniforms through a full yaw sweep, reopening saved camera view, success and failed-storage toasts, automatic toast dismissal, both language directions, reload persistence, exact unchanged scene markup on language switch, custom Persian plan names and technical notes, dynamic camera/rack/drawing/eraser interfaces, and narrow layout. No browser page errors. Source syntax and whitespace checks passed.

## 2026-12-05 · LAN launcher
Planned: add a separate bundled-runtime launcher bound to a private IPv4 address, preserving loopback preview defaults.
Completed: added Start-LAN.bat and a private-address validating Node launcher, default port 8787. Verified syntax and HTTP response on 10.10.20.24:18787, then stopped the test server. Loopback preview unchanged. Remote-device connectivity depends on routing and firewall and was not tested.

## 2026-12-06 — Plan archives
Group plans by building and floor, export CAD drawings and a complete restorable archive, and verify recovery.
Implemented building/floor/plan naming and offline ZIP export and restore. Saved the active browser's two plans to 04-maps. The first plan contains 23 walls and 17 items; the second is empty. Restored the ZIP through the editor on a separate local origin, exported again, and confirmed matching SHA-256 hashes for the complete editable data and all four drawings. Parsed both SVGs as XML.

## 2026-12-07 · Project handoff record

Planned: create a root Agent.md with the project history, archive workflow, verification results and GitHub push convention.
Completed: added and verified the root Agent.md handoff report. The report updates are local.

## 2026-12-15 | Project layout

Planned: group documentation, map archives and SVG assets; verify paths and service responses.

Completed: grouped the handoff, license, recovery guide, ZIP and symbols. Verified HTTP responses against the checkout for the page, startup module and all 57 SVG files. Marked untracked Node binaries in the inventory.

Completed: updated account branding and both legacy logo files. Verified the new logo in the browser on the administrator setup screen and matched all three served PNGs against the supplied file.

## 2026-12-15 | Docker only

Planned: retire standalone launchers and the CMD wrapper.

Completed: removed standalone Windows, LAN and Linux launchers and CMD wrapper. Direct Nodra.ps1 start confirmed all four services running; HTTP 200 and git diff --check passed.

## 2026-12-15 · Login branding and administrator provisioning

Planned: use a larger transparent logo and provision the administrator through the container instead of the login page.

## Personalization dialog

Planned: add bilingual font, size, and six-palette settings with account persistence.

Completed: implemented Persian and English personalization with seven font choices, six text sizes and six color palettes. Preferences are saved per account in PostgreSQL. Verified both languages, Apply, Cancel and reload persistence in the browser.

## Server plan exports and account controls

Planned: private server storage and scoped downloads for plan revisions, plus the profile and plan-list controls requested in review.

Completed: added private ZIP storage, PostgreSQL export metadata, scoped download authorization, and the reviewed profile and plan-list controls. Verified server-side save, ZIP contents, anonymous and view-only denial, no-store, and both browser dialogs.

## Settings preview and straight-wall joins

Planned: preview palette changes until saved; simplify labels and snap straight walls to existing edges.

Completed: renamed the appearance dialog Settings, used English font names, updated the sample and floor labels, previewed palettes live with rollback on close, and snapped new straight-wall endpoints to existing edges with flat stroke caps. Verified browser preview and rollback plus horizontal, diagonal and Shift-constrained join geometry.
