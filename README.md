# LiDAR change viewer

A web page to look through all tiles of the two [data-lidar](https://github.com/modiius/data-lidar) datasets in 3D:
both dates, the change labels and the heights. It reads the tiles straight from Hugging Face, so there is no data in
this folder and nothing to install or build.

## Open it

**https://modiius.github.io/lidar-viewer/**

To run it on your own computer instead:

```bash
git clone https://github.com/modiius/lidar-viewer.git
cd lidar-viewer
python3 -m http.server 8000 --bind 127.0.0.1
```

Then go to http://localhost:8000. Opening `index.html` directly as a file does not work: browsers block that.

## Use it

| Action | How |
|---|---|
| Rotate, move, zoom | drag, right-drag, scroll |
| Date 1, date 2, side by side | buttons, or keys `1`, `2`, `3` |
| Go to the next change, largest first | **Next change**, or key `N` |
| See the whole tile again | **Whole tile**, or key `R` |
| Hide a label | untick it. **Next change** then skips it too |
| Label, height and position of a point | double-click it |

The address in the browser contains the open tile, so you can share a link to it.

"Next change" divides the tile into squares of 50 m and visits those with at least 20 changed points. Smaller changes
are not visited.

## Files

- `index.html`, `style.css`: the page
- `tiles.js`: lists the tiles on Hugging Face and reads the `.npz` files
- `viewer.js`: the 3D view and the controls, with [three.js](https://threejs.org)

To add a dataset in the same tile format, add a line to `DATASETS` in `tiles.js`.

## Data and AI use

Urb3DCD-V2: de Gélis, Lefèvre and Corpetti, CC BY 4.0. Klagenfurt: MultiChange3D by Wang, Trybała, Wieser and Remondino,
CC BY-NC-SA 4.0 (no commercial use). The dataset pages give the full citations and what was changed.

Claude Code (Anthropic) wrote this viewer. It was tested in Chromium: all 23 tiles open, and the number of points per
label on screen equals the number in the files.
