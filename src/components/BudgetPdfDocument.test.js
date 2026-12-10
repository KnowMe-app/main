import BudgetPdfDocument from './BudgetPdfDocument';

// Regression: "Good to know" used to be a standalone title, so react-pdf could leave it alone at the
// bottom of a page while every (unbreakable) note card moved to the next page. The title must be
// in one unbreakable block together with the first note card.
const findElements = (node, predicate, found = []) => {
  if (Array.isArray(node)) {
    node.forEach(child => findElements(child, predicate, found));
    return found;
  }
  if (!node || typeof node !== 'object' || !node.props) return found;
  if (predicate(node)) found.push(node);
  findElements(node.props.children, predicate, found);
  return found;
};

const textOf = node => {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  return textOf(node.props?.children);
};

describe('BudgetPdfDocument - Good to know section', () => {
  it('keeps the section title in one unbreakable block with the first note card', () => {
    const catalog = {
      items: [],
      packages: [],
      clientNotes: {
        programMilestones: ['Stay in Kyiv for at least 14 days.'],
        surrogateMotherExpenses: ['Monthly allowance.'],
      },
    };
    const tree = BudgetPdfDocument({ catalog });
    const [titleBlock] = findElements(tree, node => node.props.wrap === false
      && findElements(node.props.children, child => textOf(child) === 'Good to know').length > 0);

    expect(titleBlock).toBeDefined();
    expect(textOf(titleBlock)).toContain('Stay in Kyiv for at least 14 days.');
    expect(textOf(titleBlock)).not.toContain('Monthly allowance.');
  });
});
