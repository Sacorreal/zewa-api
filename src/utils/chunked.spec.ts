import { chunked } from './chunked';

describe('chunked', () => {
  it('parte la lista en lotes del tamaño indicado', () => {
    expect(chunked([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
  });

  it('una lista vacía no produce lotes', () => {
    expect(chunked([], 3)).toEqual([]);
  });
});
