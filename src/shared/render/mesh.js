// Одна сетка модели на перерисовку: её используют самопроверка проекции (projection.js), окклюдер размерных линий (occlude.js)
// и полная проверка тела (lib/model.js checkSolid). Повторный mesh() того же тела в replicad не кэшируется и стоит столько же.
// Допуск 0,5 мм: на чертеже 1200–1600 px предмет 0,3–5 м — это доли пикселя; вершины сетки всё равно лежат на поверхности тела.
export const MESH = { tolerance: 0.5, angularTolerance: 0.1 };
/** прежняя точная сетка: запасной вариант, если с общей сеткой не сходится самопроверка проекции (см. projection.js) */
export const FINE = { tolerance: 0.1, angularTolerance: 0.1 };
/** параметры сетки для артикула: столы с hlr.occTol — грубая сетка окклюдера (угловой допуск 0.35), как и раньше */
export const meshOptions = (hlr) => (hlr && hlr.occTol ? { tolerance: hlr.occTol, angularTolerance: 0.35 } : { ...MESH });
/** сетка тела { vertices, triangles, opts } */
export function meshOf(solid, opts) { const m = solid.mesh(opts); return { vertices: m.vertices, triangles: m.triangles, opts }; }
