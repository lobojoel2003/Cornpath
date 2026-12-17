# How Cornpath works

This page explains what `designMaze` does, step by step, and what each check proves.

## 1. The planting grid

The field outline (lon/lat) is projected into a local East-North tangent plane anchored at the
field centroid, using exact WGS84 Earth-centred coordinates. Over a field-sized area the round trip
lon/lat → meters → lon/lat is accurate to well under a millimetre.

The grid is then rotated to the row heading:

- **columns** run along the planted rows, one column per row (width = row spacing);
- **grid rows** step along the rows (default step = row spacing, so cells are square);
- the grid is shifted so that a column is centred on the row through the A-point (by default a
  corner of the longest field edge).

A cell is therefore "this row, at this point along it". Mowing a cell means cutting the plants of
that row there. Path and wall widths are rounded **up** to whole rows, so a 7 ft path on 30 in rows
is 3 rows (7.5 ft) wide.

Cells have four states: outside the field, standing corn, mowed path, and apron (the short stub of
the entrance and exit outside the field edge).

## 2. Art

Images are traced to an ink mask with Otsu's threshold (or a threshold you choose). Themes are
vector line art and text uses a single-stroke block font, both rasterised the same way.

Each art layer is placed on the field by centre, width and rotation and **area-sampled** onto the
grid (several samples per cell), so thin pencil lines are not lost. Then:

- **fill** mode widens inked areas with a path-wide square brush — lines become paths;
- **outline** mode widens the edge of inked shapes into a path and, by default, keeps the inside
  standing as a solid corn silhouette.

Finally the art is clipped to the field (minus the border of standing corn) and cleaned with a
morphological opening: every remaining art cell lies inside a path-wide square of art, so no sliver
is narrower than a path.

## 3. The maze

Paths live on a lattice of `p × p` cell blocks separated by `w`-cell corn walls (`p` = path width in
rows, `w` = wall width in rows). The lattice offset is chosen to fit the most blocks into the field.
A block is usable only if it lies inside the field border and at least one wall width away from art
and from corn that must stay standing.

**Art rooms.** A piece of art may be connected for a walker but pinched for a mower. Cornpath finds
the positions where a path-wide box fits inside the art and groups them by connectivity (diagonal
moves allowed). Each group is a _room_: one node of the maze graph, however big.

**Links.** From each block that faces art, a straight path-wide cut is extended until a walker could
step from it into a full box of art — either straight ahead or sideways where an art box overlaps the
cut. Links that would pass within a wall width of unrelated cuts are rejected; links into different
rooms that would touch are resolved so only one is kept.

**Entrance and exit.** Straight cuts from edge blocks through the border to the outside of the field
are candidate gates. The entrance is the candidate nearest the requested spot (default: the south
side). The exit is chosen after the maze is built: the requested spot, or by maze distance
according to the difficulty, always well across the field from the entrance.

**Spanning tree.** A seeded _growing-tree_ algorithm grows a spanning tree from the entrance block.
Picking the newest cell gives long winding corridors (hard); picking a random cell gives many short
branches (easy). Art rooms may only take a limited number of connections, so the art does not turn
into a shortcut hub; the limit is relaxed only when a room is the only way to reach part of the
field. A spanning tree is a _perfect maze_: exactly one route between any two points.

**Braiding.** For easier levels a fraction of dead ends is opened into a neighbour, preferring
another dead end, which creates loops.

**Enclosed art.** Art that has no room for blocks around it (a wheel hub inside a wheel, the inside of
a letter) gets a short straight cut to the nearest reachable path.

Everything is carved into the raster: used blocks, open edges, links, all art and both gates.

## 4. The checks

The checks look only at the finished raster, not at the graph that produced it.

- **Mower width.** A box the size of the mower deck (rounded up to whole rows) is placed everywhere it
  fits inside mowed cells. Any mowed cell that no such box covers is narrower than the mower and is
  reported.
- **Solvability proof.** A breadth-first search moves the mower box one cell at a time — including
  diagonally — through mowed cells only, from the entrance apron to the exit apron. If it arrives,
  the maze is solvable by a mower-wide route; the route is kept.
- **Reachability.** Every mowed cell must be covered by a mower box the search reached. Unreachable
  areas are errors; art that could not be joined is a warning (it is still mowed, so it shows from
  the air).
- **Thin walls.** Runs of standing corn between two mowed cells that are shorter than the requested
  wall width are reported as warnings — usually tight spots inside art.

The **solution line** is found the same way with a path-wide box (which keeps to the middle of each
corridor) and then straightened wherever the box can travel in a straight line.

## 5. Clue stations

Walking along the solution, Cornpath records each block it passes through and the direction it leaves
in. Stations are spread evenly by distance along the solution, preferring blocks where the visitor has
at least two ways on. Each station stores its position, its distance from the entrance, the number of
choices and the correct compass direction.

## 6. Exports

Mowed areas are traced into exact polygons along cell edges (holes included, diagonal neighbours kept
separate) and converted back to lon/lat with the correct ring orientation for each format. Row cuts
are runs of mowed cells down each column, i.e. one mowing pass along one planted row.
