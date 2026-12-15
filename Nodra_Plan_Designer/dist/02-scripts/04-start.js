import {start} from './08-account.js';
const names = [
 "camera",
 "dome",
 "rack",
 "ap",
 "switch",
 "router",
 "printer",
 "clientPC",
 "rackServer",
 "building",
 "layers",
 "plan",
 "wall",
 "save",
 "line-tool",
 "circle-tool",
 "curve-tool",
 "tape-tool",
 "undo",
 "redo",
 "sliders",
 "trash",
 "sun",
 "moon",
 "hand",
 "pencil",
 "room",
 "eraser",
 "expand",
 "collapse",
 "door",
 "window",
 "stairs",
 "column",
 "ups",
 "patch",
 "meeting4",
 "meeting5",
 "meeting6",
 "meeting7",
 "meeting8",
 "diningTable",
 "desk",
 "deskL",
 "executiveDesk",
 "chair",
 "armchair",
 "sofa",
 "sofaL",
 "plant",
 "plantTall",
 "plantBox",
 "wasteBin",
 "cabinet",
 "rackPlan",
 "compass",
 "sampleFloor"
];
try {
 if(await start()){
 await Promise.all(names.map(async name => {
  const response = await fetch(new URL("../03-images/symbols/" + name + ".svg", import.meta.url));
  if (!response.ok) throw new Error(name + ": " + response.status);
  const fragment = document.createElement("template");
  fragment.innerHTML = await response.text();
  const svg = fragment.content.firstElementChild;
  if (svg?.localName !== "svg") throw new Error("Invalid SVG: " + name);
  paths[name] = svg.innerHTML;
 }));
 document.querySelectorAll("[data-icon]").forEach(el => { el.innerHTML = icon(el.dataset.icon); });
 document.querySelector("#compassArt").innerHTML = paths.compass;
 await import("./03-editor.js");
 }
} catch (error) {
 document.body.textContent = "بارگذاری ویرایشگر کامل نشد. اتصال سرور را بررسی و صفحه را تازه‌سازی کنید.";
 console.error(error);
} finally {
 document.body.inert = false;
}
