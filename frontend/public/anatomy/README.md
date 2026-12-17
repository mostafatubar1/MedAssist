# Anatomy asset credits

BodyParts3D, © The Database Center for Life Science licensed under CC Attribution 4.0 International. [Source license](https://dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html). The 3D body-map geometry is a locally bundled subset of the BodyParts3D 4.0 adult male reference atlas.

This MedAssist subset includes the FJ2810 skin surface and selected superficial muscle groups. The external genital projection was removed from the pelvis mesh and the surface was smoothed into a neutral shape. The source positions were quantized to signed 16-bit values with per-mesh transforms to reduce transfer size, skin triangles were split into named body groups for the optional exploded view, and the asset was converted to GLB. The viewer tags surface patches with body-map regions and uses the nearest visible tagged mesh for picking. The poster is rendered from this modified local model. MedAssist does not use the source atlas to infer diagnoses or treatment.

The pointer tap guard is adapted from `app/pointer-tap.ts` in Human Atlas by ashemag, copyright 2026, under the MIT License, at revision `1c38bf35c254a891200d3cedecfd57abebe83d8d`. Its full license text is in `HUMAN_ATLAS_MIT.txt`. Source revision: <https://github.com/ashemag/human-atlas/tree/1c38bf35c254a891200d3cedecfd57abebe83d8d>.

The 3D viewer uses Three.js under the MIT License. [Full license](THREE_MIT.txt).
