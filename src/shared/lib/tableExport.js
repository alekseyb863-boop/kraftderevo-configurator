// STL стола: столешница и подстолье — два файла в одной системе координат
// (начало — на полу в центре столешницы: x = L/2, y = W/2 номинала, z = низ ножек).
import { fuseAll, assemble, free } from "./model.js";

/** общий сдвиг обоих тел; p.L/p.W — номинал столешницы (живой край внутрь не смещает центр) */
export function tableExportShift(pieces, p) {
  const z0 = Math.min(...pieces.map((s) => s.boundingBox.bounds[0][2]));
  if (p && p.L != null && p.W != null) return [-p.L / 2, -p.W / 2, -z0];
  const [[x0, y0], [x1, y1]] = [pieces[0].boundingBox.bounds[0], pieces[0].boundingBox.bounds[1]];
  return [-(x0 + x1) / 2, -(y0 + y1) / 2, -z0];
}

/** слить тела в одно, если получится; иначе compound. Исходные parts не трогает. */
export function fuseOrCompound(parts) {
  if (parts.length === 1) return parts[0].clone();
  const copies = parts.map((s) => s.clone());
  try { return fuseAll(copies); }
  catch { free(copies); return assemble(parts); }
}

/** столешница = pieces[0], подстолье = остальные; оба сдвинуты одним вектором */
export function prepareTableExport(pieces, p) {
  const shift = tableExportShift(pieces, p);
  const top = pieces[0].translate(shift);
  const legs = pieces.slice(1).map((s) => s.translate(shift));
  const base = fuseOrCompound(legs);
  free(legs);
  return { top, base, shift };
}

const STL_OPTS = { tolerance: 0.05, angularTolerance: 0.1, binary: true };

/** два STL (ArrayBuffer) с именами <baseName>_столешница.stl и <baseName>_подстолье.stl */
export async function tableStlFiles(pieces, p, baseName) {
  const { top, base, shift } = prepareTableExport(pieces, p);
  try {
    const [topBuf, baseBuf] = await Promise.all([
      top.blobSTL(STL_OPTS).arrayBuffer(),
      base.blobSTL(STL_OPTS).arrayBuffer(),
    ]);
    return {
      shift,
      files: [
        { name: `${baseName}_столешница.stl`, buffer: topBuf },
        { name: `${baseName}_подстолье.stl`, buffer: baseBuf },
      ],
    };
  } finally { free(top, base); }
}
