import { containsPattern, escapeLike } from './like';

const BACKSLASH = String.fromCharCode(92);

describe('escapeLike', () => {
  it('escapa los comodines y la barra invertida', () => {
    expect(escapeLike(`50%_a${BACKSLASH}b`)).toBe(
      `50${BACKSLASH}%${BACKSLASH}_a${BACKSLASH}${BACKSLASH}b`,
    );
  });

  it('containsPattern envuelve el texto escapado', () => {
    expect(containsPattern('t1_')).toBe(`%t1${BACKSLASH}_%`);
  });
});
