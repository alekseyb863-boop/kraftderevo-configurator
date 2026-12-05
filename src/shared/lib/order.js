// Номер заказа на чертеже: крупный заголовок «Заказ <номер>» над текстовым блоком (название артикула становится обычной строкой).
/** текст поля -> заголовок или "" (пусто — заголовка нет); если пользователь уже написал «Заказ …», текст не дублируется */
export function orderTitle(raw) {
  const s = String(raw ?? "").trim().replace(/\s+/g, " ").slice(0, 40);
  if (!s) return "";
  return /^заказ(\s|$|[№#:])/i.test(s) ? s : `Заказ ${s}`;
}
/** строки текстового блока с заголовком заказа (первая строка — крупная жирная, остальные — обычные; у колоночного блока «Стол» становится обычной строкой над колонками) */
export const withOrder = (lines, raw) => {
  const t = orderTitle(raw);
  if (!t) return lines;
  if (Array.isArray(lines)) return [t, ...lines];
  return { title: t, lead: [lines.title, ...(lines.lead || [])].filter(Boolean), columns: lines.columns, extras: lines.extras };
};
