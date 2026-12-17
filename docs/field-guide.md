# From design to field

A practical checklist for taking a Cornpath design into the corn.

## Before planting (best)

1. **Trace the field from the planter's own boundary** if you have one (import the GeoJSON/KML), or
   trace it on the satellite map.
2. **Set the row spacing and heading exactly as planted.** If your planter logs an A-B line, use the
   A point (`--ab-point` in the CLI) so the grid columns sit on the real rows.
3. Leave room for emergency access: a wider border (`borderWidth`) and an entrance and exit near your
   parking and first-aid area.

## Designing

- Aim for paths at least one row wider than your mower deck. The checks fail if any path is narrower
  than the mower.
- Text needs to be big: letters with internal gaps (A, B, E, R…) need roughly 10 m of height per
  letter at 30 in rows and 7 ft paths. The thin-wall warnings show where art is tight.
- Use **fill** mode for line drawings, sketches and text, and **outline** for solid logos.
- Keep the seed. The same inputs and seed always re-create the same maze.

## Cutting

There are two common ways to cut a maze, and Cornpath supports both.

### With GPS guidance

1. Export the **Shapefile** (or GeoJSON/KML, depending on what your display or desktop software
   imports). Coordinates are WGS84 longitude/latitude (EPSG:4326).
2. Load `cornpath_paths` (areas to mow) and, if your system can show lines, `cornpath_row_cuts`
   (one line per mowing pass along a row).
3. Mow or till along the paths while the plants are still small enough for your equipment.

### By hand, with the cut sheet

`cut-sheet.csv` lists every pass: the row number counted across the field, and where the cut starts
and ends measured **along the row from the field edge named in the column header** (for example
`from_E_edge_m`). Walk each row with a measuring wheel and flags, mark the start and end of each cut,
then mow between the flags. GPS end points are included for checking with a phone.

## Before opening

- Walk every path with the **staff map**. Confirm the solution works and every clue station is where
  the map shows it.
- Print the **visitor map** for the gate. It shows the art, entrance, exit, clue stations, a scale bar
  and north arrow.
- Put the clue-station answer key (on the staff map) with your trivia boards: the correct answer at
  station _n_ points the way listed.

GPS accuracy, planter drift, end rows and headlands vary from field to field. Always check the cut file
against the field before you mow.
