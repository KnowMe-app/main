/**
 * Сторінки записів, від яких наперед відомі лише адреси.
 *
 * `readRecords(refs)` читає записи пачкою і повертає їх у тому самому порядку;
 * `null` означає, що запису тут більше не місце (вирішений, порожній,
 * видалений). Такий вибуває, а сторінка добирається наступними. Прочитане
 * лишається в памʼяті, доки його не забудуть (`forget`).
 */
export const createPagedRecords = ({ refs: initialRefs, pageSize, readRecords }) => {
  let refs = initialRefs;
  const loaded = new Map();
  // Чинне читання кожного запису. Забутий посеред читання запис не має
  // повернутись у памʼять старою відповіддю.
  const reading = new Map();

  const read = async missing => {
    const token = {};
    missing.forEach(item => reading.set(item.key, token));
    const records = await readRecords(missing);
    missing.forEach((item, index) => {
      if (reading.get(item.key) !== token) return;
      reading.delete(item.key);
      loaded.set(item.key, records[index] || null);
    });
  };

  return {
    loadPage: async requestedPage => {
      for (;;) {
        const totalPages = Math.max(1, Math.ceil(refs.length / pageSize));
        const start = (Math.min(requestedPage, totalPages) - 1) * pageSize;
        const pageRefs = refs.slice(start, start + pageSize);
        const missing = pageRefs.filter(item => !loaded.has(item.key));
        // eslint-disable-next-line no-await-in-loop
        if (missing.length) await read(missing);
        const isGone = item => loaded.has(item.key) && !loaded.get(item.key);
        const records = pageRefs.map(item => loaded.get(item.key)).filter(Boolean);
        if (records.length === pageRefs.length) return { records, count: refs.length, totalPages };
        refs = refs.filter(item => !isGone(item));
      }
    },
    forget: matches => refs.filter(matches).forEach(item => {
      loaded.delete(item.key);
      reading.delete(item.key);
    }),
    has: matches => refs.some(matches),
    addFirst: item => { refs = [item, ...refs]; },
  };
};
