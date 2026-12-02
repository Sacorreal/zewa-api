import { compareByProperty } from './property-key';

describe('compareByProperty', () => {
  it('ordena por torre y apartamento en orden natural', () => {
    const properties = [
      { section: '2', unit: '101' },
      { section: '10', unit: '101' },
      { section: '2', unit: '20' },
      { section: 'A', unit: '3' },
    ];
    expect([...properties].sort(compareByProperty)).toEqual([
      { section: '2', unit: '20' },
      { section: '2', unit: '101' },
      { section: '10', unit: '101' },
      { section: 'A', unit: '3' },
    ]);
  });
});
