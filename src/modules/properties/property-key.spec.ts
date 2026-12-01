import { compareByProperty } from './property-key';

describe('compareByProperty', () => {
  it('ordena por torre y apartamento en orden natural', () => {
    const properties = [
      { tower: '2', unit: '101' },
      { tower: '10', unit: '101' },
      { tower: '2', unit: '20' },
      { tower: 'A', unit: '3' },
    ];
    expect([...properties].sort(compareByProperty)).toEqual([
      { tower: '2', unit: '20' },
      { tower: '2', unit: '101' },
      { tower: '10', unit: '101' },
      { tower: 'A', unit: '3' },
    ]);
  });
});
