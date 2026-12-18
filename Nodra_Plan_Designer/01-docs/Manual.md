# EITC Floor Planner Manual

The planner is a Persian, right-to-left editor for building layouts and network
equipment. The first floor opens with a furnished example. The second starts
empty. Each floor has its own walls, items and editing history.

## Run with Docker

See the [container manager](../05-container-management/Manual.md).

## File inventory

Paths are relative to the project root. Numbers in this inventory also identify
files whose names are used by browsers, hosting, contributors or the launch
command. Directory and filename prefixes group the remaining source and assets.

| No. | File | Purpose |
| --- | --- | --- |
| 01 | [README.md](README.md) | Persian quick start and instructions for drawing, navigating and placing equipment. |
| 02 | [01-docs/Manual.md](Manual.md) | English file inventory, startup instructions, editing controls and data format. |
| 03 | [AGENTS.md](AGENTS.md) | Project instructions for contributors and agents, including the preview address, browser verification and work-log convention. |
| 04 | [Agent.md](Agent.md) | Dated record of planned work, implemented changes, checks and follow-up items. Earlier work is summarized from the available repository history. |
| 05 | [.openai/hosting.json](../.openai/hosting.json) | Associates the project with its hosting configuration and selects `dist` as the static web root. |
| 06 | [02-tools/serve.cjs](../02-tools/serve.cjs) | Stable Node.js launch command. Loads the local preview implementation. |
| 07 | [02-tools/01-preview.cjs](../02-tools/01-preview.cjs) | Serves GET and HEAD requests from the web root, supplies MIME types and supports the six former flat asset URLs in local preview. |
| 08 | [dist/index.html](../dist/index.html) | Browser entry point. Defines the RTL layout, plan selector, plan management dialog and category selector, SVG canvas, inspector, and script order. |
| 09 | [dist/01-styles/01-editor.css](../dist/01-styles/01-editor.css) | Loads Vazir and styles both themes, the tool library, the plan, mobile layouts and expanded view. |
| 10 | [dist/02-scripts/01-library.js](../dist/02-scripts/01-library.js) | Defines the symbol lookup, equipment and furniture types, dimensions, office groups, drawing tools and rack parts. Also provides shared Persian number formatting. |
| 11 | [dist/02-scripts/02-plan.js](../dist/02-scripts/02-plan.js) | Defines the sample and empty floors, the scale of 30 plan units per meter, SVG drawing functions, camera visibility polygons, column outlines, access-point range circles, window sight openings, brush clipping, curved attachments, enclosed room shading and circular geometry. |
| 12 | [dist/02-scripts/03-editor.js](../dist/02-scripts/03-editor.js) | Binds the interface to the active floor. Handles selection, drawing, snapping, drag and drop, camera technical details, access-point and rack editing, named plans, drawing tools, viewport changes, storage and per-plan undo/redo. |
| 13 | [dist/03-images/01-logo.png](../dist/03-images/01-logo.png) | Compatibility path for the current Plan Designer logo. |
| 14 | [dist/04-fonts/01-vazir.ttf](../dist/04-fonts/01-vazir.ttf) | Local Persian typeface referenced by the stylesheet through a relative URL. |
| 15 | [02-tools/runtime/LICENSE](../02-tools/runtime/LICENSE) | Bundled Node.js and third-party license notices. |
| 16 | [dist/02-scripts/04-start.js](../dist/02-scripts/04-start.js) | Loads local SVG geometry and initializes the editor. |
| 17 | [dist/03-images/symbols/ap.svg](../dist/03-images/symbols/ap.svg) | SVG artwork for ap. |
| 18 | [dist/03-images/symbols/armchair.svg](../dist/03-images/symbols/armchair.svg) | SVG artwork for armchair. |
| 19 | [dist/03-images/symbols/building.svg](../dist/03-images/symbols/building.svg) | SVG artwork for building. |
| 20 | [dist/03-images/symbols/cabinet.svg](../dist/03-images/symbols/cabinet.svg) | SVG artwork for cabinet. |
| 21 | [dist/03-images/symbols/camera.svg](../dist/03-images/symbols/camera.svg) | SVG artwork for camera. |
| 22 | [dist/03-images/symbols/chair.svg](../dist/03-images/symbols/chair.svg) | SVG artwork for chair. |
| 23 | [dist/03-images/symbols/collapse.svg](../dist/03-images/symbols/collapse.svg) | SVG artwork for collapse. |
| 24 | [dist/03-images/symbols/column.svg](../dist/03-images/symbols/column.svg) | SVG artwork for column. |
| 25 | [dist/03-images/symbols/compass.svg](../dist/03-images/symbols/compass.svg) | SVG artwork for compass. |
| 26 | [dist/03-images/symbols/desk.svg](../dist/03-images/symbols/desk.svg) | SVG artwork for desk. |
| 27 | [dist/03-images/symbols/deskL.svg](../dist/03-images/symbols/deskL.svg) | SVG artwork for desk l. |
| 28 | [dist/03-images/symbols/diningTable.svg](../dist/03-images/symbols/diningTable.svg) | SVG artwork for dining table. |
| 29 | [dist/03-images/symbols/dome.svg](../dist/03-images/symbols/dome.svg) | SVG artwork for dome. |
| 30 | [dist/03-images/symbols/door.svg](../dist/03-images/symbols/door.svg) | SVG artwork for door. |
| 31 | [dist/03-images/symbols/eraser.svg](../dist/03-images/symbols/eraser.svg) | SVG artwork for eraser. |
| 32 | [dist/03-images/symbols/executiveDesk.svg](../dist/03-images/symbols/executiveDesk.svg) | SVG artwork for executive desk. |
| 33 | [dist/03-images/symbols/expand.svg](../dist/03-images/symbols/expand.svg) | SVG artwork for expand. |
| 34 | [dist/03-images/symbols/hand.svg](../dist/03-images/symbols/hand.svg) | SVG artwork for hand. |
| 35 | [dist/03-images/symbols/layers.svg](../dist/03-images/symbols/layers.svg) | SVG artwork for layers. |
| 36 | [dist/03-images/symbols/meeting4.svg](../dist/03-images/symbols/meeting4.svg) | SVG artwork for meeting 4. |
| 37 | [dist/03-images/symbols/meeting5.svg](../dist/03-images/symbols/meeting5.svg) | SVG artwork for meeting 5. |
| 38 | [dist/03-images/symbols/meeting6.svg](../dist/03-images/symbols/meeting6.svg) | SVG artwork for meeting 6. |
| 39 | [dist/03-images/symbols/meeting7.svg](../dist/03-images/symbols/meeting7.svg) | SVG artwork for meeting 7. |
| 40 | [dist/03-images/symbols/meeting8.svg](../dist/03-images/symbols/meeting8.svg) | SVG artwork for meeting 8. |
| 41 | [dist/03-images/symbols/moon.svg](../dist/03-images/symbols/moon.svg) | SVG artwork for moon. |
| 42 | [dist/03-images/symbols/patch.svg](../dist/03-images/symbols/patch.svg) | SVG artwork for patch. |
| 43 | [dist/03-images/symbols/pencil.svg](../dist/03-images/symbols/pencil.svg) | SVG artwork for pencil. |
| 44 | [dist/03-images/symbols/plan.svg](../dist/03-images/symbols/plan.svg) | SVG artwork for plan. |
| 45 | [dist/03-images/symbols/plant.svg](../dist/03-images/symbols/plant.svg) | SVG artwork for plant. |
| 46 | [dist/03-images/symbols/plantBox.svg](../dist/03-images/symbols/plantBox.svg) | SVG artwork for plant box. |
| 47 | [dist/03-images/symbols/plantTall.svg](../dist/03-images/symbols/plantTall.svg) | SVG artwork for plant tall. |
| 48 | [dist/03-images/symbols/rack.svg](../dist/03-images/symbols/rack.svg) | SVG artwork for rack. |
| 49 | [dist/03-images/symbols/rackPlan.svg](../dist/03-images/symbols/rackPlan.svg) | SVG artwork for rack plan. |
| 50 | [dist/03-images/symbols/redo.svg](../dist/03-images/symbols/redo.svg) | SVG artwork for redo. |
| 51 | [dist/03-images/symbols/room.svg](../dist/03-images/symbols/room.svg) | SVG artwork for room. |
| 52 | [dist/03-images/symbols/router.svg](../dist/03-images/symbols/router.svg) | SVG artwork for router. |
| 53 | [dist/03-images/symbols/sampleFloor.svg](../dist/03-images/symbols/sampleFloor.svg) | SVG artwork for sample floor. |
| 54 | [dist/03-images/symbols/sliders.svg](../dist/03-images/symbols/sliders.svg) | SVG artwork for sliders. |
| 55 | [dist/03-images/symbols/sofa.svg](../dist/03-images/symbols/sofa.svg) | SVG artwork for sofa. |
| 56 | [dist/03-images/symbols/sofaL.svg](../dist/03-images/symbols/sofaL.svg) | SVG artwork for sofa l. |
| 57 | [dist/03-images/symbols/stairs.svg](../dist/03-images/symbols/stairs.svg) | SVG artwork for stairs. |
| 58 | [dist/03-images/symbols/sun.svg](../dist/03-images/symbols/sun.svg) | SVG artwork for sun. |
| 59 | [dist/03-images/symbols/switch.svg](../dist/03-images/symbols/switch.svg) | SVG artwork for switch. |
| 60 | [dist/03-images/symbols/trash.svg](../dist/03-images/symbols/trash.svg) | SVG artwork for trash. |
| 61 | [dist/03-images/symbols/undo.svg](../dist/03-images/symbols/undo.svg) | SVG artwork for undo. |
| 62 | [dist/03-images/symbols/ups.svg](../dist/03-images/symbols/ups.svg) | SVG artwork for ups. |
| 63 | [dist/03-images/symbols/wall.svg](../dist/03-images/symbols/wall.svg) | SVG artwork for wall. |
| 64 | [dist/03-images/symbols/wasteBin.svg](../dist/03-images/symbols/wasteBin.svg) | SVG artwork for waste bin. |
| 65 | [dist/03-images/symbols/window.svg](../dist/03-images/symbols/window.svg) | SVG artwork for window. |
| 66 | [dist/03-images/symbols/save.svg](../dist/03-images/symbols/save.svg) | Floppy-disk icon for manual plan saving. |
| 67 | [dist/03-images/symbols/line-tool.svg](../dist/03-images/symbols/line-tool.svg) | Straight-line drawing icon. |
| 68 | [dist/03-images/symbols/circle-tool.svg](../dist/03-images/symbols/circle-tool.svg) | Unfilled circle drawing icon. |
| 69 | [dist/03-images/symbols/curve-tool.svg](../dist/03-images/symbols/curve-tool.svg) | Single-curve drawing icon. |
| 70 | [dist/03-images/symbols/tape-tool.svg](../dist/03-images/symbols/tape-tool.svg) | Retractable tape-measure icon. |

The page loads library and geometry definitions first. The startup module loads the artwork and then initializes the editor. Add image files to `dist/03-images/` and update their references and
this inventory when introducing new assets.

## Editing a floor

- Choose the floor at the top. In drawing mode, drag the pencil or click two
  points to draw a wall. Hold Shift to lock the axis. The room tool makes four
  walls from opposite corners. The ruler measures without adding geometry.
- Use the hand to pan or move a wall. A green point indicates a potential
  joint. A dashed blue guide shows parallel alignment. The wheel pans
  vertically, Alt + wheel pans horizontally, and Ctrl + wheel zooms around the
  pointer. The percentage button restores the initial view.
- In equipment mode, click a tile and then the plan, or drag the tile onto the
  plan. The office category includes separate table, seating and storage lists.
  The inspector adjusts size and transparency before or after placement.
- Place a bullet camera near a straight wall or a curve. A dome can be placed freely. Select a camera
  to show its coverage and edit the range, direction or field of view. Walls
  and columns block camera sight. Click its coverage area once, then drag it to
  rotate the camera.
- Select an access point to show its dashed range circle. Set the radius in
  meters with the slider or numeric field. The initial radius is 5 meters.
- Use the Design palette to place doors, windows, columns and stairs. Mark both ends of a window on a straight wall or a single curve. It stays attached
  when the wall moves. Select a network rack to add or remove internal parts.
  The schematic rack is a floor-plan symbol.
- Use the inspector or Delete to remove a selection. Ctrl/Cmd + Z undoes an
  edit on the current floor. Add Shift to redo it. Escape cancels an active
  placement or gesture.

| 71 | [dist/02-scripts/05-camera-view.js](../dist/02-scripts/05-camera-view.js) | Lazy WebGL camera preview generated from plan geometry. |
| 72 | [dist/03-images/nodra-logo.png](../dist/03-images/nodra-logo.png) | Compatibility path for the current Plan Designer logo. |
| 73 | [dist/02-scripts/06-i18n.js](../dist/02-scripts/06-i18n.js) | Persistent Persian/English interface localization; excludes SVG plan artwork and user content. |

## Additional drawing controls

- Left-click a component in selection/Hand mode to select it and show its inspector. Right-click a straight wall and choose Rotate to show two endpoint handles. Drag either handle to rotate about the opposite endpoint. Shift snaps the rotation to 15-degree increments. Mounted cameras and windows follow the wall.

- Drop a door near a gap between facing wall segments. It aligns and sizes to the gap. Use the door inspector to rotate 180 degrees or mirror the swing.

- Switch plans directly in the plan dropdown. The layers icon opens plan management. Add Plan creates a draft row. Save Plan commits the name on that row.
- Draw a rectangle from opposite corners or a circle from its center to its rim. To make a circular arc, draw a chord and then drag it to the desired bend.
- Choose Whole Eraser to delete an object or an entire line. Choose Partial Eraser to cut a gap in a line or curve. Set the partial eraser diameter in meters with the size slider.
- In selection mode, left-click geometry to select it. Right-click a straight wall for measurement, deletion and rotation.
- Choose Text and click the canvas. The inspector edits the content, size, color, weight, italic styling and underline.
- Camera rays pass through window spans, and the remaining wall sections block them.

The Technical Details tab stores the IP, MAC, manufacturer, model, protocol, port and notes of each camera. Entries are saved locally with the plan.

## Saved plans and maintenance

The header language button switches between Persian RTL and English LTR. It saves the choice under `eitc-floor-studio-v1language`. Interface labels, dialogs, properties and notifications follow that choice. Plan artwork, text annotations, custom plan names and form values are preserved. Save shows a three-second status toast; storage failures show an error instead of success.

The editor saves JSON under `eitc-floor-studio-v1` in browser local storage.
Keys `1` and `2` identify the floors. Each floor holds `walls` and `items`
arrays and a `sample` flag. Wall objects store IDs and two endpoints. Items
store IDs, type, position, number and type-specific properties. Camera mounts
and window openings reference a wall ID and positions along that wall.

The theme is stored separately under `eitc-floor-studio-v1theme`. Undo and
redo use in-memory snapshots, with up to 80 undo entries per floor. Reloading
restores the saved plan and theme and starts new history stacks. Older items
without size or transparency settings render at 100% size and 0% transparency.

When changing the renderer, check both the sample floor and an existing saved
plan. Panning moves the viewport. During active placement or drawing, the
editor also updates the pointer preview. Camera coverage depends on the camera
settings, walls and the scaled outlines of columns.


The drawing toolbar shows icons with English hover labels. The network library includes printer.svg (printer), clientPC.svg (client workstation) and rackServer.svg (rack-mount server). These SVGs live in dist/03-images and can be placed as individual devices.

## Camera 3D preview

Drag inside the preview to change yaw and downward tilt. The sliders stay synchronized. Save Settings commits the new view. Door headers extend from 2.1 m to the ceiling.

The preview lens stays at least 0.16 m from nearby wall centre lines (0.12 m outside the modeled wall face), with corner clearance and 0.08 m ceiling clearance. Changing yaw does not move the lens. A mounted camera's wall side is retained when saving its view, so reopening a rotated view keeps the same side. These rendering offsets leave the 2D plan position unchanged.

Select a camera and open Camera 3D View. The preview loads on demand and releases its GPU resources and resize observer on closing. It renders walls, curves, window openings, columns, simple furnishing volumes and a ceiling. The 3D colors derive from the active editor palette; small rounded bevels soften volume edges. Geometry is rebuilt only when the ceiling height changes during that opening.

The editable default clear ceiling height is 2.8 m. This is a modeling default, not a universal Iranian legal ceiling height. The third edition of National Building Regulations Part 4 specifies minima by occupancy, including 2.6 m under the residential conditions in 4-7-1-1-9. A published engineering example uses 2.76 m clear height. Sources:
- https://civil808.com/sites/default/files/mabhas_4.pdf
- https://raheng.com/ (engineering notes on residential clear height)

Dome offset defaults to 0 m and bullet offset defaults to 0.3 m. Tilt defaults to 20 degrees. Save commits ceilingHeight on the plan and ceilingOffset and tilt on the camera. Window sill and head heights are modeled as 0.9 and 2.1 m and furniture is simplified. This is a geometric preview.

## Plan folders and recovery

| No. | File | Purpose |
| --- | --- | --- |
| 74 | dist/02-scripts/07-archive.js | Portable drawings, folder naming, archive creation and restore validation. |
| 75 | dist/02-scripts/fflate.js | Bundled offline ZIP codec, fflate 0.8.2. |
| 76 | 01-docs/licenses/fflate-LICENSE.txt | ZIP codec license. |
| 77 | 04-maps/ | Exported snapshot and extracted drawings from the local editor. |

Open Edit Building Plans to assign a building, floor and plan name, then save the row. Existing plans use Main Building by default. Download ZIP backup includes every plan from the current browser. Extract it to browse Plans/Buildings/<building>/Floors/<floor>/<plan>/. Each folder contains a standalone SVG drawing and an ASCII R12 DXF. In CAD, use metres (one drawing unit = one metre). DXF includes wall and window lines, drawn shapes, text, and labeled equipment and furnishing locations. SVG includes the rendered symbols and the sample background.

Restore backup accepts the original ZIP and replaces the browser's plans after confirmation. The backup.json inside the ZIP contains editable geometry, equipment properties, and placement relationships. The extracted files and the ZIP are snapshots. Download a fresh ZIP after later edits.

| No. | File | Purpose |
| --- | --- | --- |
| 78 | [Handoff.md](Handoff.md) | Project handoff, archive workflow, verification and Git history. |
| 79 | [Container manager](../05-container-management/Manual.md) | Installation and operations. |
| 80 | [Docker recovery](../05-container-management/DOCKER.md) | Deployment and data recovery. |
| 81 | [Map archives](../04-maps/archives/) | Original ZIP exports. |
| 82 | [Server](../server/) | API, authentication, database, snapshots and backups. |
| 83 | [Plan Designer logo](../dist/03-images/nodra-plan-designer-logo.png) | Logo for the editor header, account screen, and browser tab. |
| 84 | [Personalization styles](../dist/01-styles/03-personalization.css) | Typeface declarations, shared palette colors, and dialog styles. |
| 85 | [Personalization dialog](../dist/02-scripts/10-personalization.js) | Bilingual font, size, and color controls with account persistence. |
| 86 | [Bundled fonts](../dist/04-fonts/) | Vazir, Cairo, Changa, IBM Plex Sans Arabic, and Estedad, with license files for the newly added fonts. |

## Server plan downloads

PostgreSQL stores editable plan revisions in plan_revisions. The plan_exports table links each export to a plan and revision, with the relative file path, byte size, checksums, and creation time. The plan_exports Docker volume is mounted at /var/lib/nodra/plan-exports. The app writes archives and the database container mounts the volume read-only.

The download button returns the latest saved revision as a ZIP with Plans/backup.json. Use the import button to restore it as a new plan. Access requires both plan.view and plan.export in the plan's scope. The built-in administrator role has both. The app sends plan responses with Cache-Control: no-store; the editor holds open plans and undo history in memory.

Files can be regenerated from a restored database if the exports volume is missing. To copy all previously generated ZIPs as files, back up that volume separately.
