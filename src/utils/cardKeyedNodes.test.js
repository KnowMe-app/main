import fs from 'fs';
import path from 'path';

import { COLLECTION_LABELS } from '../components/AddNewProfileAccountDeletions';
import { resolvePlanCollection } from './accountDeletion';
import { cardKeyedAdminNodes } from './cardKeyedNodes';

jest.mock('../components/config', () => ({ auth: {} }));

const catalog = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'functions/dataCatalog.json'), 'utf8'));

describe('каталог вузлів (functions/dataCatalog.json) і застосунок', () => {
  it('видалення картки знімає рівно ті гілки, які каталог позначив removeKeyed', () => {
    const expected = catalog.filter(entry => entry.onCardDelete === 'removeKeyed').map(entry => entry.path).sort();
    expect(cardKeyedAdminNodes('{cardId}').map(node => node.path).sort()).toEqual(expected);
  });

  it('кожна колекція, яку очищення акаунта покаже в аналізі, має назву словами', () => {
    const missing = catalog
      .filter(entry => ['remove', 'sweep'].includes(entry.onAccountDelete))
      .map(entry => resolvePlanCollection(entry.path))
      .filter(collection => !COLLECTION_LABELS[collection]);
    expect([...new Set(missing)]).toEqual([]);
  });
});
