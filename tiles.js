// Finds and reads the tiles of the two data-lidar datasets on Hugging Face.
import { unzipSync } from "fflate";

const HUB = "https://huggingface.co";

export const DATASETS = {
  urb3dcd_v2: { repo: "modyybiick/urb3dcd-v2-1m-tiles", title: "Urb3DCD-V2", about: "Lyon, simulated LiDAR" },
  klagenfurt: { repo: "modyybiick/klagenfurt-1m-tiles", title: "Klagenfurt", about: "MultiChange3D, real LiDAR, thinned at random" },
  klagenfurt_voxel: { repo: "modyybiick/klagenfurt-voxel-tiles", title: "Klagenfurt (voxel)", about: "MultiChange3D, real LiDAR, thinned with a 2 m voxel grid" },
};

/** List the tiles of a dataset: [{ id, split, name, megabytes, url }]. */
export async function listTiles(dataset) {
  const { repo } = DATASETS[dataset];
  const response = await fetch(`${HUB}/api/datasets/${repo}?blobs=true`);
  if (!response.ok) throw new Error(`Hugging Face answered ${response.status} for ${repo}`);
  const { sha, siblings } = await response.json();
  return siblings.filter((file) => file.rfilename.endsWith(".npz")).map((file) => {
    const [split, name] = file.rfilename.replace(".npz", "").split("/");
    const url = `${HUB}/datasets/${repo}/resolve/${sha}/${file.rfilename}`; // the sha changes when the data does
    return { id: `${dataset}/${split}/${name}`, split, name, megabytes: file.size / 1e6, url };
  });
}

/** Download a tile (only the first time) and return its arrays by name: coord, segment, coord_t1, ... */
export async function readTile(url) {
  const cache = await globalThis.caches?.open("tiles"); // missing when the page is not on https or localhost
  let response = await cache?.match(url);
  if (!response) {
    response = await fetch(url);
    if (!response.ok) throw new Error(`Hugging Face answered ${response.status}`);
    await cache?.put(url, response.clone());
  }
  const files = unzipSync(new Uint8Array(await response.arrayBuffer()));
  return Object.fromEntries(Object.entries(files).map(([name, bytes]) => [name.replace(".npy", ""), readNpy(bytes)]));
}

/** Read one NumPy .npy file. Covers only the types the tiles use. */
function readNpy(bytes) {
  const start = 10 + new DataView(bytes.buffer, bytes.byteOffset).getUint16(8, true);
  const type = /'descr': '([^']+)'/.exec(new TextDecoder().decode(bytes.subarray(10, start)))[1];
  const data = bytes.slice(start).buffer;
  if (type === "<f4") return new Float32Array(data);
  if (type === "<f8") return new Float64Array(data);
  if (type === "|i1") return new Int8Array(data);
  if (type.startsWith("<U")) { // text: 4 bytes per character, filled up with zeros
    const length = Number(type.slice(2)), codes = new Uint32Array(data);
    return Array.from({ length: codes.length / length }, (_, i) =>
      String.fromCodePoint(...codes.subarray(i * length, (i + 1) * length)).replace(/\0+$/, ""));
  }
  throw new Error(`Unknown NumPy type ${type}`);
}
