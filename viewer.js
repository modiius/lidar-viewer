// Shows both dates of a tile in 3D with one shared camera.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { DATASETS, listTiles, readTile } from "./tiles.js";

// Colour of label 0, 1, ...: the same hues as in the data-lidar notebooks, in their dark-background version.
const LABEL_COLOURS = ["#9c9c9c", "#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23"];
const VIRIDIS = ["#440154", "#3b528b", "#21918c", "#5ec962", "#fde725"];
const CELL = 50; // metres: "Next change" visits the squares of this size with the most changed points
const MIN_CHANGED = 20; // and skips squares with fewer changed points than this

const $ = (selector) => document.querySelector(selector);
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const state = { view: "both", colour: "label" };
let tiles = {};      // id -> tile from listTiles
let tile = null;     // the tile on screen: { id, dates, names, origin, low, high }
let hidden = new Set(); // labels switched off in the legend
let changes = [], change = -1; // places for "Next change"

// ---------- 3D scene ----------

const canvas = $("canvas");
THREE.ColorManagement.enabled = false; // show colours exactly as given, so that they match the legend
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
renderer.setPixelRatio(devicePixelRatio);
renderer.setScissorTest(true);
const camera = new THREE.PerspectiveCamera(45, 1, 1, 10000);
camera.up.set(0, 0, 1);
const controls = new OrbitControls(camera, canvas);
controls.screenSpacePanning = false; // pan along the ground
controls.maxPolarAngle = Math.PI / 2;
controls.addEventListener("change", render);
const material = new THREE.PointsMaterial({ size: Number($("#size").value), vertexColors: true });
const scenes = [new THREE.Scene(), new THREE.Scene()]; // date 1, date 2

/** The parts of the canvas in use: [{ date, x, width }], date 0 or 1. */
function panes() {
  const { clientWidth: width } = canvas;
  if (state.view === "both") return [0, 1].map((date) => ({ date, x: (date * width) / 2, width: width / 2 }));
  return [{ date: state.view === "date1" ? 0 : 1, x: 0, width }];
}

function render() {
  const height = canvas.clientHeight;
  for (const { date, x, width } of panes()) {
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setViewport(x, 0, width, height);
    renderer.setScissor(x, 0, width, height);
    renderer.setClearColor("#191919");
    renderer.render(scenes[date], camera);
  }
}

/** Look at a point from the south, at the given distance. */
function lookAt(x, y, z, distance) {
  controls.target.set(x, y, z);
  camera.position.set(x, y - distance * 0.7, z + distance * 0.7);
  controls.update();
  render();
}

function showWholeTile() {
  if (!tile) return;
  const box = new THREE.Box3().setFromBufferAttribute(tile.dates[1].points.geometry.attributes.position);
  const centre = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
  const paneAspect = panes()[0].width / canvas.clientHeight;
  lookAt(centre.x, centre.y, tile.low, 1.25 * Math.max(size.y, (1.2 * size.x) / paneAspect));
  change = -1;
}

// ---------- One tile ----------

async function openTile(id) {
  if (!tiles[id]) return;
  for (const link of document.querySelectorAll(".tile")) link.toggleAttribute("aria-current", link.hash === `#${id}`);
  $("#status").textContent = `Loading ${tiles[id].name} (${tiles[id].megabytes.toFixed(1)} MB)…`;
  let data;
  try {
    data = await readTile(tiles[id].url);
  } catch (error) {
    if (currentId() === id) $("#status").textContent = `Could not load ${tiles[id].name}: ${error.message}`;
    return;
  }
  if (currentId() !== id) return; // another tile was chosen in the meantime

  const heights = [data.coord_t1, data.coord].flatMap((coord) =>
    Array.from({ length: Math.ceil(coord.length / 30) }, (_, i) => coord[30 * i + 2])).sort((a, b) => a - b);
  tile = {
    id, names: data.label_names, origin: data.origin,
    low: heights[Math.floor(0.01 * heights.length)], high: heights[Math.floor(0.99 * heights.length)],
    dates: [[data.coord_t1, data.segment_t1], [data.coord, data.segment]].map(([coord, segment], date) => {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.BufferAttribute(coord, 3));
      geometry.setAttribute("color", new THREE.BufferAttribute(new Uint8Array(coord.length), 3, true));
      const points = new THREE.Points(geometry, material);
      scenes[date].children[0]?.geometry.dispose();
      scenes[date].clear().add(points);
      return { coord, segment, points };
    }),
  };
  hidden = new Set();
  paint();
  filter();
  drawLegend();
  showWholeTile();
  const [before, after] = tile.dates.map(({ segment }) => segment.length.toLocaleString("en"));
  $("#status").textContent = `${tiles[id].name}: ${before} points at date 1, ${after} at date 2. `
    + "Drag to rotate, right-drag to move, scroll to zoom, double-click a point for details.";
}

/** Colour all points. In label colours, unchanged points are grey and lighter the higher they are. */
function paint() {
  const labels = LABEL_COLOURS.map(rgb), ramp = VIRIDIS.map(rgb);
  for (const { coord, segment, points } of tile.dates) {
    const colour = points.geometry.attributes.color;
    for (let i = 0; i < segment.length; i++) {
      const height = Math.min(1, Math.max(0, (coord[3 * i + 2] - tile.low) / (tile.high - tile.low)));
      const step = Math.min(ramp.length - 2, Math.floor(height * (ramp.length - 1)));
      const part = height * (ramp.length - 1) - step;
      for (let c = 0; c < 3; c++) {
        colour.array[3 * i + c] = state.colour === "height" ? ramp[step][c] * (1 - part) + ramp[step + 1][c] * part
          : segment[i] > 0 ? labels[segment[i]][c] : 60 + 130 * height;
      }
    }
    colour.needsUpdate = true;
  }
}

/** Draw only the points whose label is switched on, and find the places for "Next change" among them. */
function filter() {
  const cells = new Map();
  for (const { coord, segment, points } of tile.dates) {
    const visible = new Uint32Array(segment.length);
    let count = 0;
    for (let i = 0; i < segment.length; i++) {
      if (hidden.has(Math.max(0, segment[i]))) continue; // -1 (no label) goes with "unchanged"
      visible[count++] = i;
      if (segment[i] <= 0) continue;
      const column = Math.floor(coord[3 * i] / CELL), row = Math.floor(coord[3 * i + 1] / CELL);
      const key = `${column},${row}`;
      if (!cells.has(key)) cells.set(key, { column, row, count: 0, sum: [0, 0, 0] });
      const cell = cells.get(key);
      cell.count++;
      for (let c = 0; c < 3; c++) cell.sum[c] += coord[3 * i + c];
    }
    points.geometry.setIndex(new THREE.BufferAttribute(visible.slice(0, count), 1));
  }
  changes = [];
  for (const cell of [...cells.values()].sort((a, b) => b.count - a.count)) {
    const isNear = (other) => Math.abs(cell.column - other.column) <= 1 && Math.abs(cell.row - other.row) <= 1;
    if (cell.count >= MIN_CHANGED && !changes.some(isNear)) changes.push(cell); // one stop per neighbourhood
  }
  change = -1;
  $("#next").disabled = changes.length === 0;
}

function nextChange() {
  if (changes.length === 0) return;
  change = (change + 1) % changes.length;
  const { count, sum } = changes[change];
  lookAt(...sum.map((total) => total / count), 170);
  $("#status").textContent = `Change ${change + 1} of ${changes.length}, largest first.`;
}

function drawLegend() {
  const counts = tile.dates.map(({ segment }) => {
    const total = {};
    for (const label of segment) total[label] = (total[label] ?? 0) + 1;
    return total;
  });
  const dates = [0, 1].filter((date) => !(-1 in counts[date])); // the dates that have labels
  const number = (date, label) => `<td>${(counts[date][label] ?? 0).toLocaleString("en")}</td>`;
  const rows = tile.names.map((name, label) => `
    <tr><td><label><input type="checkbox" value="${label}">
      <span class="swatch" style="background:${LABEL_COLOURS[label]}"></span>${name}</label></td>
      ${dates.map((date) => number(date, label)).join("")}</tr>`);
  const note = dates.length === 1 ? "Date 1 has no labels." : "Changed means removed at date 1, added at date 2.";
  const metres = (z) => `${Math.round(z + tile.origin[2])} m`;
  $("#legend div").innerHTML = `
    <table><tr><th></th>${dates.map((date) => `<th>Date ${date + 1}</th>`).join("")}</tr>${rows.join("")}</table>
    <p>${note}</p>` + (state.colour === "height" ? `<p class="scale">${metres(tile.low)}
      <i style="background:linear-gradient(to right, ${VIRIDIS.join()})"></i>${metres(tile.high)}</p>` : "");
  for (const box of document.querySelectorAll("#legend input")) box.checked = !hidden.has(Number(box.value));
}

/** Centre the view on the double-clicked point and describe it. */
function pick(event) {
  if (!tile) return;
  const pane = panes().findLast(({ x }) => event.offsetX >= x);
  camera.aspect = pane.width / canvas.clientHeight;
  camera.updateProjectionMatrix();
  const ray = new THREE.Raycaster();
  ray.params.Points.threshold = 1;
  ray.setFromCamera(new THREE.Vector2(
    (2 * (event.offsetX - pane.x)) / pane.width - 1, 1 - (2 * event.offsetY) / canvas.clientHeight), camera);
  const [hit] = ray.intersectObject(tile.dates[pane.date].points);
  if (!hit) return;
  const { coord, segment } = tile.dates[pane.date];
  const [x, y, z] = [0, 1, 2].map((c) => coord[3 * hit.index + c]);
  const [fullX, fullY, height] = [x, y, z].map((value, c) => (value + tile.origin[c]).toFixed(1));
  camera.position.add(new THREE.Vector3(x, y, z).sub(controls.target));
  controls.target.set(x, y, z);
  controls.update();
  render();
  $("#status").textContent = `Date ${pane.date + 1}, ${tile.names[segment[hit.index]] ?? "no label"}: `
    + `height ${height} m, x ${fullX}, y ${fullY}`;
}

// ---------- Page ----------

const currentId = () => decodeURIComponent(location.hash.slice(1)); // the address holds the open tile

function choose(setting, value) {
  state[setting] = value;
  for (const button of document.querySelectorAll(`#${setting} button`)) {
    button.setAttribute("aria-pressed", button.dataset.value === value);
  }
  $("#stage").dataset.view = state.view;
  if (tile && setting === "colour") {
    paint();
    drawLegend();
  }
  render();
}

for (const setting of ["view", "colour"]) {
  $(`#${setting}`).addEventListener("click", (event) => event.target.dataset.value && choose(setting, event.target.dataset.value));
  choose(setting, state[setting]);
}
$("#next").addEventListener("click", nextChange);
$("#reset").addEventListener("click", showWholeTile);
$("#size").addEventListener("input", (event) => { material.size = Number(event.target.value); render(); });
$("#legend").addEventListener("change", ({ target }) => {
  hidden[target.checked ? "delete" : "add"](Number(target.value));
  filter();
  render();
});
canvas.addEventListener("dblclick", pick);
addEventListener("keydown", ({ key, ctrlKey, metaKey, altKey }) => {
  if (ctrlKey || metaKey || altKey) return;
  if (key === "n") nextChange();
  if (key === "r") showWholeTile();
  if (key === "1") choose("view", "date1");
  if (key === "2") choose("view", "date2");
  if (key === "3") choose("view", "both");
});
addEventListener("hashchange", () => openTile(currentId()));
new ResizeObserver(() => {
  renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
  render();
}).observe(canvas);

for (const [dataset, { repo, title, about }] of Object.entries(DATASETS)) {
  const section = document.createElement("section");
  section.innerHTML = `<h2>${title}</h2><p>${about} · <a href="https://huggingface.co/datasets/${repo}">dataset</a></p>`;
  $("#tiles").append(section);
  try {
    const list = await listTiles(dataset);
    for (const split of ["Train", "Val", "Test"]) {
      const inSplit = list.filter((item) => item.split === split);
      if (inSplit.length > 0) section.insertAdjacentHTML("beforeend", `<h3>${split}</h3>`);
      for (const item of inSplit) {
        tiles[item.id] = item;
        section.insertAdjacentHTML("beforeend",
          `<a class="tile" href="#${item.id}">${item.name.replace("_", " ")} <span>${item.megabytes.toFixed(1)} MB</span></a>`);
      }
    }
  } catch (error) {
    section.insertAdjacentHTML("beforeend", `<p>Could not list the tiles: ${error.message}</p>`);
  }
}
if (tiles[currentId()]) openTile(currentId());
else location.hash = "urb3dcd_v2/Test/LyonS";
